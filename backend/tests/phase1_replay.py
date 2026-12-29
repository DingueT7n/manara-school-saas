"""Run the Phase 1 HTTP contract against a seeded, disposable school deployment."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
from urllib import error, parse, request


class Failure(Exception):
    pass


def check(ok, message):
    if not ok:
        raise Failure(message)


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def transport(base, *, check_headers=None):
    opener = request.build_opener(NoRedirect())

    def send(method, path, headers, payload):
        data = None if payload is None else json.dumps(payload).encode()
        query = request.Request(base.rstrip('/') + path, data=data, method=method, headers=headers)
        try:
            response = opener.open(query, timeout=30)
        except error.HTTPError as response_error:
            response = response_error
        with response:
            if check_headers is not None:
                check_headers(method, path, response.headers)
            raw = response.read()
            return response.status, json.loads(raw) if raw else None

    return send


def run(cfg, send, fixture):
    a, b = cfg['schoolA'], cfg['schoolB']
    session, date, student = cfg['sessionId'], cfg['date'], cfg['studentId']
    token = None
    count = 0

    def call(method, path, expected, body=None, school=None, bearer=None):
        nonlocal count
        headers = {'Accept': 'application/json', 'Content-Type': 'application/json'}
        if school:
            headers['X-Tenant'] = school
        if bearer:
            headers['Authorization'] = 'Bearer ' + bearer
        status, value = send(method, path, headers, body)
        check(status == expected, f'{method} {path.split("?")[0]} expected {expected}, received {status}')
        count += 1
        return value

    def credentials(role):
        return {'email': cfg[role + 'Email'], 'password': os.environ[cfg[role + 'PasswordEnv']]}

    login = '/api/identity/login/email'
    selection = '/api/identity/login/select-tenant'
    challenge = call('POST', login, 200, credentials('teacher'))
    check(challenge['requiresTenantSelection'] is True and not challenge.get('auth'), 'login challenge shape')
    check({a, b} <= {t['tenantIdentifier'] for t in challenge['tenants']}, 'eligible school options')
    choose = {'selectionToken': challenge['selectionToken'], 'tenantIdentifier': a}
    chosen = call('POST', selection, 200, choose)
    auth = chosen['auth']
    check(chosen['requiresTenantSelection'] is False and auth['tenantIdentifier'] == a, 'selected tenant')
    token = auth['jwtToken']['token']
    replay = call('POST', selection, 401, choose)
    check(replay['status'] == 401, 'consumed selection challenge')
    profile = call('GET', '/api/users/me', 200, school=a, bearer=token)
    check(profile['id'] == auth['userId'], 'profile identity')
    denied = call('GET', '/api/users/me', 403, school=b, bearer=token)
    check(denied['code'] == 'TENANT_TOKEN_MISMATCH', 'tenant boundary error')
    admin = call('POST', login, 200, credentials('admin'), school=a)['auth']
    check(admin['tenantIdentifier'] == a, 'admin tenant')
    report = '/api/v1/reports/students'
    call('GET', report, 200, school=a, bearer=admin['jwtToken']['token'])
    call('GET', report, 403, school=a, bearer=token)

    base = '/api/v1/mobile/teacher/'
    day = call('GET', base+'day-overview?'+parse.urlencode({'date':date}), 200, school=a, bearer=token)
    check(day['date'] == date and any(s['id'] == session for s in day['sessions']), 'assigned session in day overview')
    page = call('GET', base+'students?pageSize=5', 200, school=a, bearer=token)
    check(len(page['items']) <= 5 and isinstance(page['hasNextPage'], bool), 'mobile student pagination')
    if page['hasNextPage']:
        next_page = call('GET', base+'students?'+parse.urlencode({'cursor':page['nextCursor']}), 200, school=a, bearer=token)
        check(not ({i['id'] for i in page['items']} & {i['id'] for i in next_page['items']}), 'duplicate cursor row')

    def read_row():
        roster = call('GET', base+'attendance-roster?'+parse.urlencode({'sessionId': session, 'date': date}), 200, school=a, bearer=token)
        check(roster['session']['id'] == session and roster['date'] == date, 'roster identity')
        return next(r for r in roster['students'] if r['id'] == student)

    row = read_row()
    check(row['revision'] == 'missing', 'fixture requires an unmarked student on this occurrence')
    batch = '/api/v1/attendance/batch'
    def payload(notes, revision):
        return {'sessionId':session, 'date':date, 'replaceMissingRecords':False,
                'records':[dict(fixture['record'], studentId=student, hifzNotes=notes, expectedRevision=revision)]}

    call('POST', batch, 200, payload('Initial mark', 'missing'), a, token)
    saved = read_row()
    revision = saved['revision']
    check(saved['status'] == 'p' and re.fullmatch('[a-f0-9]{64}', revision), 'saved attendance revision and status')
    check(saved['recordedBy']['userId'] == auth['userId'], 'attendance attribution')
    headers = {'Authorization':'Bearer '+token,'X-Tenant':a,'Content-Type':'application/json'}
    notes = fixture['competingNotes']
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(send,'POST',batch,headers,payload(note,revision)) for note in notes]
        results = [f.result() for f in futures]
    check(sorted(s for s,_ in results) == [200,409], 'one competing edit must win and one must conflict')
    winner = next(i for i,(s,_) in enumerate(results) if s == 200)
    problem = results[1-winner][1]
    check(problem['errorType'] == 'School.Attendance.RevisionConflict', 'stable revision conflict category')
    final = read_row()
    check(final['attendanceNotes'] == notes[winner] and final['revision'] != revision, 'winning edit persisted')
    print(f'{count+2} HTTP expectations passed, including the concurrent write pair.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('config', type=Path)
    args = parser.parse_args()
    settings = json.loads(args.config.read_text())
    fixtures = json.loads(Path(__file__).with_name('fixtures.json').read_text())
    run(settings, transport(settings['baseUrl']), fixtures)
