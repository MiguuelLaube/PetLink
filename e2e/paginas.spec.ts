import { expect, test, type Page } from '@playwright/test';
import { login, skipSplash, watchConsole } from './helpers';

/** Abre a página e confere: sem erro no console, sem tela de erro, sem chamada à API falhando. */
async function visit(page: Page, path: string) {
  const failed: string[] = [];
  const onRes = (r: import('@playwright/test').Response) => {
    if (r.url().includes('/api/') && r.status() >= 500) failed.push(`${r.status()} ${r.url()}`);
  };
  page.on('response', onRes);
  await page.goto(path);
  await expect(page.getByRole('main')).toBeVisible();
  await page.waitForLoadState('load');
  await page.waitForTimeout(400);
  await expect(page.getByText(/Algo deu errado|Tentar de novo/)).toHaveCount(0);
  page.off('response', onRes);
  expect(failed, `${path}: ${failed.join(', ')}`).toEqual([]);
}

test.beforeEach(async ({ page }) => skipSplash(page));

test('páginas públicas abrem sem erro', async ({ page, request }) => {
  const check = watchConsole(page);
  const pets = await (await request.get('/api/pets')).json();
  const ongs = await (await request.get('/api/ongs')).json();
  const news = await (await request.get('/api/content/news')).json();
  for (const path of [
    '/', '/adocao', `/adocao/${pets[0].id}`, '/ongs', `/ongs/${ongs[0].id}`, '/lar-temporario', '/doar',
    '/sobre', '/contato', '/faq', `/noticias/${news[0].id}`, '/entrar', '/cadastro', '/cadastro-ong',
  ]) {
    await visit(page, path);
  }
  await page.goto('/pagina-que-nao-existe');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  check();
});

const PANELS: Array<{ email: string; path: string; tabs: string[] }> = [
  { email: 'adotante@petlink.local', path: '/minha-conta', tabs: ['adocoes', 'favoritos', 'lar-temporario', 'dados'] },
  { email: 'ong@petlink.local', path: '/ong/painel', tabs: ['visao-geral', 'pets', 'candidatos', 'lar-temporario', 'perfil', 'conta'] },
  { email: 'admin@petlink.local', path: '/admin', tabs: ['visao-geral', 'pets', 'ongs', 'usuarios', 'conteudo', 'mensagens'] },
];

for (const p of PANELS) {
  test(`painel ${p.path}: todas as abas abrem sem erro`, async ({ page }) => {
    const check = watchConsole(page);
    await login(page, p.email);
    for (const tab of p.tabs) {
      await visit(page, `${p.path}?aba=${tab}`);
      await expect(page.getByRole('tabpanel')).toBeVisible();
    }
    check();
  });
}

test('formulários públicos: contato e cadastro de adotante', async ({ page }) => {
  const check = watchConsole(page);
  await page.goto('/contato');
  const main = page.getByRole('main');
  await main.getByRole('textbox', { name: 'Nome', exact: false }).first().fill('Visitante Teste');
  await main.getByRole('textbox', { name: 'E-mail', exact: false }).first().fill('visitante@teste.com');
  await main.getByRole('textbox', { name: /Mensagem/ }).fill('Quero saber como ser voluntário no PetLink.');
  await main.getByRole('button', { name: /Enviar/ }).click();
  await expect(page.getByText(/enviad|recebemos|obrigad/i).first()).toBeVisible();

  await page.goto('/cadastro');
  const f = page.getByRole('main');
  await f.getByRole('textbox', { name: /Nome/ }).fill('Teste Navegador');
  await f.getByRole('textbox', { name: /E-mail/ }).fill(`nav${Date.now()}@teste.com`);
  await f.getByRole('textbox', { name: /Telefone|WhatsApp/ }).fill('11912345678');
  const pw = f.locator('input[autocomplete="new-password"]');
  await pw.nth(0).fill('Senha1234');
  await pw.nth(1).fill('Senha1234');
  await f.getByRole('checkbox').check();
  await f.getByRole('button', { name: /Criar conta|Cadastrar/ }).click();
  await expect(page).toHaveURL(/minha-conta|\/$/);
  check();
});
