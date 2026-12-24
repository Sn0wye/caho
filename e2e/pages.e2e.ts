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

for (const path of ['/dashboard', '/rooms', '/room/ABC123']) {
  test(`${path} without a session redirects to sign-in`, async ({ page }) => {
    await page.goto(path);

    await expect(page).toHaveURL('/login');
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  });
}
