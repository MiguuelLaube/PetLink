import { expect, test, type Page } from '@playwright/test';
import { login, logout, skipSplash, watchConsole } from './helpers';

test.beforeEach(async ({ page }) => skipSplash(page));

async function fillPetForm(page: Page, name: string, photo = true) {
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('textbox', { name: 'Nome', exact: true }).fill(name);
  await dlg.getByLabel('Idade aproximada').fill('1 ano');
  await dlg.getByLabel('Descrição').fill('Muito brincalhão, adora bolinhas e se dá bem com todo mundo.');
  await dlg.getByRole('button', { name: 'Continuar' }).click();
  await dlg.getByRole('button', { name: 'Adicionar' }).first().click();
  await dlg.getByRole('textbox', { name: 'Vacina', exact: true }).fill('V10');
  await dlg.getByLabel('Aplicada em').fill('2026-10-01');
  await dlg.getByLabel('Próximo reforço').fill('2027-10-01');
  await dlg.getByRole('button', { name: 'Continuar' }).click();
  await dlg.getByRole('button', { name: 'Continuar' }).click();
  if (photo) await dlg.locator('input[type=file]').setInputFiles('e2e/foto-teste.png');
  await dlg.getByRole('button', { name: 'Continuar' }).click();
  await expect(dlg.getByText(/direto para o catálogo/)).toBeVisible();
  await dlg.getByRole('button', { name: 'Salvar ficha' }).click();
}

test('ONG aprovada publica o pet na hora; o admin pode ocultar', async ({ page }) => {
  const check = watchConsole(page);
  const name = `Biscoito ${Date.now() % 10000}`;
  await login(page, 'ong@petlink.local');
  await page.goto('/ong/painel?aba=pets');
  await page.getByRole('button', { name: 'Cadastrar pet' }).click();
  await fillPetForm(page, name);
  await expect(page.getByText('Pet cadastrado e publicado no catálogo!')).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: name });
  await expect(row.getByText('Publicado')).toBeVisible();
  await logout(page);

  await page.goto('/adocao');
  await expect(page.getByRole('link', { name, exact: true })).toBeVisible();

  await login(page, 'admin@petlink.local');
  await page.goto('/admin?aba=pets');
  await page.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: 'Ocultar' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Foto sem o animal aparecendo direito.');
  await page.getByRole('dialog').getByRole('button', { name: 'Ocultar do catálogo' }).click();
  await expect(page.getByText(/Pet ocultado do catálogo/)).toBeVisible();
  await logout(page);

  await page.goto('/adocao');
  await expect(page.getByText(/animais encontrados/)).toBeVisible();
  await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
  check();
});

test('admin cria a conta da ONG, que entra e publica o primeiro pet', async ({ page }) => {
  const check = watchConsole(page);
  const n = Date.now() % 100000;
  const email = `ong${n}@teste.local`;
  const pet = `Pipoca ${n % 10000}`;
  await login(page, 'admin@petlink.local');
  await page.goto('/admin?aba=ongs');
  await page.getByRole('button', { name: 'Nova ONG' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Nome da ONG').fill(`Patinhas ${n}`);
  await dlg.getByLabel('CNPJ').fill('11444777000161');
  await dlg.getByLabel('Responsável').fill('Carla Souza');
  await dlg.getByLabel('Telefone / WhatsApp').fill('(11) 97777-1234');
  await dlg.getByLabel('Endereço').fill('Rua das Flores, 10 - Centro');
  await dlg.getByLabel('Cidade').fill('Campinas');
  await dlg.getByLabel('UF').selectOption('SP');
  await dlg.getByLabel('Sobre a ONG').fill('Resgatamos cães e gatos abandonados na região de Campinas desde 2015.');
  await dlg.getByLabel('E-mail de acesso da ONG').fill(email);
  await dlg.getByLabel('Senha inicial').fill('Ong12345');
  await dlg.getByRole('button', { name: 'Criar ONG' }).click();
  await expect(page.getByText(/ONG criada e aprovada/)).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: `Patinhas ${n}` })).toBeVisible();
  await logout(page);

  await login(page, email, 'Ong12345');
  await page.goto('/ong/painel?aba=pets');
  await page.getByRole('button', { name: 'Cadastrar pet' }).click();
  await fillPetForm(page, pet);
  await expect(page.getByText('Pet cadastrado e publicado no catálogo!')).toBeVisible();
  await logout(page);

  await page.goto('/adocao');
  await expect(page.getByRole('link', { name: pet, exact: true })).toBeVisible();
  check();
});

test('lar temporário: relato → ONG aceita → promove a pet no catálogo', async ({ page }) => {
  const check = watchConsole(page);
  const name = `Tigrinho ${Date.now() % 10000}`;
  await login(page, 'adotante@petlink.local');
  await page.goto('/lar-temporario');
  await page.getByLabel('Nome provisório').fill(name);
  await page.getByLabel('Espécie').selectOption('Gato');
  await page.getByLabel('Porte').selectOption('Pequeno');
  await page.getByLabel('Cidade onde está').fill('São Paulo');
  await page.getByLabel('UF').selectOption('SP');
  await page.getByLabel('O que aconteceu?').fill('Filhote miando sozinho embaixo de um carro há dois dias, parece saudável.');
  await page.getByLabel('Telefone para contato').fill('(11) 98888-1234');
  await page.locator('input[type=file]').setInputFiles('e2e/foto-teste.png');
  await page.getByLabel(/Autorizo que as ONGs/).check();
  await page.getByRole('button', { name: 'Enviar relato' }).click();
  await expect(page).toHaveURL(/aba=lar-temporario/);
  await expect(page.getByRole('listitem').filter({ hasText: name }).getByText('Aguardando ONG')).toBeVisible();
  await logout(page);

  await login(page, 'ong@petlink.local');
  await page.goto('/ong/painel?aba=lar-temporario');
  const card = page.getByRole('listitem').filter({ hasText: name });
  await card.getByRole('button', { name: 'Aceitar acolhimento' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Aceitar' }).click();
  await expect(card.getByText('Aceito')).toBeVisible();
  await card.getByRole('button', { name: 'Promover a pet' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('textbox', { name: 'Nome', exact: true })).toHaveValue(name);
  await dlg.getByLabel('Idade aproximada').fill('2 meses');
  await dlg.getByLabel('Faixa etária').selectOption('Filhote');
  for (const step of ['Saúde', 'Comportamento', 'Fotos', 'Revisão']) {
    await dlg.getByRole('button', { name: 'Continuar' }).click();
    await expect(dlg.locator('[aria-current="step"]')).toContainText(step);
  }
  await dlg.getByRole('button', { name: 'Salvar ficha' }).click();
  await expect(page.getByText('Pet cadastrado e publicado no catálogo!')).toBeVisible();
  await expect(card.getByText('Virou ficha')).toBeVisible();
  await page.goto('/ong/painel?aba=pets');
  await expect(page.getByRole('listitem').filter({ hasText: name }).getByText('Publicado')).toBeVisible();
  await logout(page);

  await login(page, 'adotante@petlink.local');
  await page.goto('/minha-conta?aba=lar-temporario');
  const mine = page.getByRole('listitem').filter({ hasText: name });
  await expect(mine.getByText('Aceito', { exact: true })).toBeVisible();
  await expect(mine.getByText('Já está no catálogo')).toBeVisible();
  check();
});
