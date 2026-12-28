import { expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

// The real action imports `server-only`, which throws outside Next.
mock.module('@/actions/sign-out', () => ({ signOutAction: () => {} }));

const { DashboardUserNav } = await import('./dashboard-user-nav');

test('the account menu button of a user without an avatar shows initials and has a name', () => {
  const html = renderToStaticMarkup(
    <DashboardUserNav
      user={{
        id: '1',
        name: null,
        email: null,
        username: 'maria clara',
        avatarUrl: null
      }}
    />
  );

  expect(html).toContain('aria-label="Menu da conta"');
  expect(html).toContain('>MC<');
});
