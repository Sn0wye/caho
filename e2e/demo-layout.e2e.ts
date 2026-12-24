import { expect, test } from '@playwright/test';

test('the layout picked in the navbar survives a reload', async ({ page }) => {
  // Only the 3D table's HUD: this is about the toggle, not the scene.
  await page.goto('/demo?layers=hud');
  // The HUD only renders in the browser, so once it shows the toggle works.
  await expect(
    page.getByRole('heading', { name: 'Aguardando jogadores' })
  ).toBeVisible();

  const use3D = page.getByRole('button', { name: 'Usar Mesa 3D' });
  const useClassic = page.getByRole('button', { name: 'Usar Layout clássico' });
  const table = page.getByTestId('table-3d');

  await useClassic.click();
  await expect(use3D).toBeVisible();
  await expect(table).toBeHidden();

  await page.reload();
  await expect(use3D).toBeVisible();
  await expect(table).toBeHidden();

  await use3D.click();
  await expect(table).toBeVisible();
});

test('the 3D table opens with no console errors', async ({ page }) => {
  // WebGL runs in software in CI, so draw few pixels and allow for a slow one.
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 800, height: 450 });
  const errors: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', error => errors.push(error.message));

  // Stays in this phase until this Player plays, however slow the scene is.
  await page.goto('/demo?phase=playing&bots=2&pick=1');

  const table = page.getByTestId('table-3d');
  await expect(table.locator('canvas')).toBeVisible();
  // The curtain over the canvas lifts once every shader is built and the scene
  // has been drawn.
  await expect(table.locator('> [aria-hidden]').first()).toHaveCSS(
    'opacity',
    '0',
    { timeout: 40_000 }
  );
  await expect(
    page.getByRole('heading', { name: 'Escolha sua carta' })
  ).toBeVisible();
  expect(errors).toEqual([]);
});
