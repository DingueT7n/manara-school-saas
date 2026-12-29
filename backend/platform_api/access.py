ADMIN = 'PlatformAdmin'
PERMISSIONS = ['platform:monitoring:read', 'platform:tenants:read', 'platform:operations:read']
BUILT_INS = {'Platform.Monitoring': PERMISSIONS[:2], 'Platform.Operations': [PERMISSIONS[0], PERMISSIONS[2]]}
