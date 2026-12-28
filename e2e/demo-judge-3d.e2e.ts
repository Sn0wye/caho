import { expect, type Page, test } from '@playwright/test';

// Cards are drawn on the canvas, so the test clicks where they land at this
// size, again and again until the HUD answers: they take a moment to get there.
const VIEWPORT = { width: 800, height: 450 };
const ANSWER = { x: 437, y: 250 };
const HAND_CARD = { x: 400, y: 425 };
const SLOW = { timeout: 20_000 };

const clickCard = (page: Page, card: typeof ANSWER, button: string) =>
  expect(async () => {
    await page.mouse.click(card.x, card.y);
    await expect(page.getByRole('button', { name: button })).toBeVisible({
      timeout: 1000
    });
  }).toPass({ timeout: 40_000 });

test('the Judge starts with no pick when judging again', async ({ page }) => {
  // WebGL runs in software in CI.
  test.setTimeout(90_000);
  await page.setViewportSize(VIEWPORT);
  // Three Players, so this one judges Rounds 1 and 4. Only the layers it needs.
  await page.goto(
    '/demo?phase=judging&judge=me&bots=2&pick=1&speed=10&layers=cards,camera,hud'
  );

  const hint = page.getByText('Clique na pior atrocidade da mesa.');
  await expect(hint).toBeVisible();
  await clickCard(page, ANSWER, 'Essa é a pior!');
  await page.getByRole('button', { name: 'Essa é a pior!' }).click();

  for (const round of [2, 3]) {
    // The last Round's result stays on the table for a few seconds.
    await expect(page.getByText(`Rodada ${round}`)).toBeVisible(SLOW);
    await clickCard(page, HAND_CARD, 'Jogar essa atrocidade');
    await page.getByRole('button', { name: 'Jogar essa atrocidade' }).click();
  }

  await expect(
    page.getByRole('heading', { name: 'Escolha a resposta vencedora' })
  ).toBeVisible(SLOW);
  await expect(page.getByText('Rodada 4')).toBeVisible();
  await expect(hint).toBeVisible();
});
