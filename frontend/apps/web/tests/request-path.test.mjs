import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isRelativeApiPath } from '../src/shared/api/requestPath.ts';
test('school and kernel routes remain accepted', () => {
  for(const route of ['/students','/files/a/media-url','/members?search=https%3A%2F%2Fexample.com']) assert.equal(isRelativeApiPath(route),true);
});
test('authenticated clients reject absolute, protocol relative and ambiguous paths', () => {
  for(const route of [undefined,null,'https://other.example/file','//other.example/file','/\\other.example','/\n/evil.example',' /students','students','']) assert.equal(isRelativeApiPath(route),false);
});
