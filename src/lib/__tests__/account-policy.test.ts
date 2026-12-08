// The permission matrix, spelled out cell by cell so that any change to who
// may do what fails here and has to be made on purpose.
import { Role } from '../account.store';
import {
  authorizeGlobal,
  authorizeTarget,
  GLOBAL_ACTIONS,
  TARGET_ACTIONS,
  TargetAction,
} from '../account-policy';

const ROLE_ACTIONS: TargetAction[] = ['promote', 'demote'];

// expected[actor][target] = actions allowed
const EXPECTED: Record<Role, Record<Role, TargetAction[]>> = {
  owner: { owner: [], admin: TARGET_ACTIONS, user: TARGET_ACTIONS },
  admin: {
    owner: [],
    admin: [],
    user: TARGET_ACTIONS.filter((a) => !ROLE_ACTIONS.includes(a)),
  },
  user: { owner: [], admin: [], user: [] },
};

const ROLES: Role[] = ['owner', 'admin', 'user'];

describe.each(ROLES)('actor %s', (actor) => {
  describe.each(ROLES)('on a %s', (target) => {
    it.each(TARGET_ACTIONS)('%s', (action) => {
      const d = authorizeTarget(
        { username: 'me', role: actor },
        { username: 'them', role: target },
        action
      );
      expect(d.ok).toBe(EXPECTED[actor][target].includes(action));
    });
  });
});

it('nobody can act on their own account through admin actions', () => {
  for (const role of ['owner', 'admin'] as Role[]) {
    for (const action of TARGET_ACTIONS) {
      const d = authorizeTarget(
        { username: 'me', role },
        { username: 'me', role: role === 'owner' ? 'user' : role },
        action
      );
      expect(d).toEqual({
        ok: false,
        status: 400,
        error: '无法对自己进行此操作',
      });
    }
  }
});

it('explains refusals with the right status', () => {
  const owner = { username: 'boss', role: 'owner' as Role };
  const admin = { username: 'ann', role: 'admin' as Role };
  const user = { username: 'uma', role: 'user' as Role };
  expect(authorizeTarget(admin, owner, 'disable')).toMatchObject({
    status: 403,
    error: '无法操作站长',
  });
  expect(
    authorizeTarget(admin, { ...admin, username: 'adam' }, 'disable')
  ).toMatchObject({ status: 403 });
  expect(authorizeTarget(admin, user, 'promote')).toMatchObject({
    status: 403,
  });
  expect(authorizeTarget(user, user, 'disable')).toMatchObject({ status: 403 });
});

it('global actions: owner all, admin all but the full login history, user none', () => {
  for (const a of GLOBAL_ACTIONS) {
    expect(authorizeGlobal('owner', a).ok).toBe(true);
    expect(authorizeGlobal('admin', a).ok).toBe(a !== 'viewAllLogins');
    expect(authorizeGlobal('user', a).ok).toBe(false);
  }
});
