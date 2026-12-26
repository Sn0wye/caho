import { expect, test } from '@playwright/test';

test('the landing page leads to sign-in', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle('Cartas contra a humanidade online!');
  await expect(
    page.getByRole('heading', { name: 'Cartas contra a humanidade online' })
  ).toBeVisible();

  await page.getByRole('link', { name: 'Começar' }).click();
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
});

for (const path of [
  '/dashboard',
  '/rooms',
  '/create-room',
  '/settings',
  '/settings/themes'
]) {
  test(`${path} without a session redirects to sign-in`, async ({ page }) => {
    await page.goto(path);

    await expect(page).toHaveURL('/login');
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  });
}

test('a room link opened without a session keeps the Room through sign-in and sign-up', async ({
  page
}) => {
  await page.goto('/room/abc123');
  await expect(page).toHaveURL('/login?room=ABC123');

  await page.getByRole('link', { name: 'Registre-se' }).click();
  await expect(page).toHaveURL('/register?room=ABC123');
  await expect(page.getByRole('heading', { name: 'Registro' })).toBeVisible();

  await page.getByRole('link', { name: 'Faça login' }).click();
  await expect(page).toHaveURL('/login?room=ABC123');
});

test('sign-in drops a room that is not a room code', async ({ page }) => {
  await page.goto('/login?room=//evil.example');

  await page.getByRole('link', { name: 'Registre-se' }).click();
  await expect(page).toHaveURL('/register');
});
