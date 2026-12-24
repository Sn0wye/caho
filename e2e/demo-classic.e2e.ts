import { expect, test, type Page } from '@playwright/test';

// `speed` only hurries the bots. Phases that wait for this Player never time
// out, so the tests act on those and never race a bot.
const openDemo = (page: Page, params: string) =>
  page.goto(`/demo?layout=classic&bots=2&points=1&pick=1&speed=5&${params}`);

test('plays from the lobby to the final Ranking', async ({ page }) => {
  await openDemo(page, 'phase=lobby');

  await expect(
    page.getByRole('heading', { name: 'Aguardando jogadores' })
  ).toBeVisible();
  const start = page.getByRole('button', { name: 'Começar jogo para todos!' });
  await expect(page.getByText('3/8 jogadores · 2 prontos')).toBeVisible();
  await expect(start).toBeDisabled();
  await page.getByRole('button', { name: 'Estou pronto' }).click();
  await start.click();

  await expect(
    page.getByRole('heading', { name: 'Escolha sua carta' })
  ).toBeVisible();
  // White Cards are the only buttons signed with the game's name.
  const hand = page.getByRole('button', { name: /CAHO$/ });
  await expect(hand).toHaveCount(10);
  // The fan overlaps every card but the last.
  await hand.last().click();
  await expect(hand).toHaveCount(9);
  await page.getByRole('button', { name: 'Estou pronto!' }).click();

  // The bots only judge once this Player's card is in.
  await expect(
    page.getByRole('dialog', { name: /levou essa!$/ })
  ).toContainText('Agora com 1 ponto.');
  // Covered by the result until it closes itself.
  await expect(
    page.getByRole('link', { name: 'Jogar novamente' })
  ).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('listitem').first()).toContainText('1 ponto');
});

test('the Judge picks the winning answer', async ({ page }) => {
  await openDemo(page, 'phase=judging&judge=me');

  await expect(
    page.getByRole('heading', { name: 'Hora do julgamento!' })
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^Resposta/ })).toHaveCount(2);
  const confirm = page.getByRole('button', { name: 'Essa é a pior!' });
  await expect(confirm).toBeHidden();

  const answer = page.getByRole('button', { name: 'Resposta 2' });
  await answer.click();
  await expect(answer).toHaveAttribute('aria-pressed', 'true');
  const sentence = await answer.innerText();
  await confirm.click();

  const result = page.getByRole('dialog', { name: /levou essa!$/ });
  await expect(result).toContainText('Agora com 1 ponto.');
  // The result repeats the sentence the Judge picked, not the other one.
  expect(await result.innerText()).toContain(sentence);
});
