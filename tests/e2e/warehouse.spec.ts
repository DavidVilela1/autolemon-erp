/**
 * @file Browser end-to-end flow (real API + real Postgres + real browser):
 * invitation → password → TOTP enrolment → login with MFA → administrator home (module menu and
 * dashboard) → Armazém → structure → SKU → receiving by scanner → scan-verified putaway → stock
 * visible → Vendas: customer and internal order reserving stock, vehicle identification, parts
 * cross-reference, core options and values; passkey registration, sign-in and step-up with a CDP virtual authenticator; plus axe
 * accessibility checks and CSP header presence.
 * @module tests/e2e
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { totpNow } from '../../apps/api/src/platform/auth/totp.js';

const PASSWORD = 'cavalo correto bateria agrafo 2026';
const token = process.env.E2E_INVITE!;
const email = process.env.E2E_EMAIL!;
let secret = '';

/** Waits for the next TOTP step so a fresh code is never a replay. */
async function freshCode(): Promise<string> {
  const msInStep = Date.now() % 30_000;
  await new Promise((r) => setTimeout(r, 30_000 - msInStep + 500));
  return totpNow(secret);
}

test.describe.configure({ mode: 'serial' });

/** Saves a screenshot for the release notes when E2E_SHOTS_DIR is set (never in CI). */
async function shot(page: Page, name: string): Promise<void> {
  if (process.env.E2E_SHOTS_DIR) await page.screenshot({ path: `${process.env.E2E_SHOTS_DIR}/${name}.png`, fullPage: true });
}

/**
 * Navigates via the sidebar and waits until the target page's <h1> is rendered. Several pages
 * share field names (e.g. "Código"), so interacting before the route switch completes could
 * fill the previous page's form on slower machines (observed on GitHub runners).
 */
async function go(page: Page, link: string, heading: string): Promise<void> {
  await page.getByRole('link', { name: link, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

test('invitation enrolment, MFA login and accessible login page', async ({ page }) => {
  const res = await page.goto(`/#/convite/${token}`);
  expect(res?.headers()['content-security-policy']).toContain("script-src 'self'");
  await expect(page).toHaveURL(/#\/convite$/); // token removed from address bar
  await page.getByRole('textbox', { name: /Palavra-passe/ }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Continuar' }).click();
  secret = (await page.getByLabel('Chave secreta TOTP').innerText()).trim();
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  await page.getByRole('textbox', { name: 'Código de 6 dígitos' }).fill(totpNow(secret));
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Conta ativada')).toBeVisible();
  await page.getByRole('button', { name: 'Ir para o início de sessão' }).click();

  const a11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(a11y.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  await page.getByRole('textbox', { name: 'E-mail' }).fill(email);
  await page.getByRole('textbox', { name: 'Palavra-passe' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel(/Código da aplicação/).fill(await freshCode());
  await page.getByRole('button', { name: 'Verificar' }).click();
  // Administrators land on the ERP home: module menu + dashboard.
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Módulos', exact: true }).getByRole('link')).toHaveCount(2); // Armazém, Vendas
  await expect(page.getByRole('heading', { name: 'Fluxo de mercadoria · últimos 14 dias' })).toBeVisible();
  const a11yHome = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(a11yHome.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  await page.getByRole('navigation', { name: 'Módulos', exact: true }).getByRole('link', { name: 'Armazém' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Stock' })).toBeVisible();
  // No tokens in web storage.
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(storage).toBe('{}{}');

  // --- structure
  await go(page, 'Estrutura', 'Estrutura do armazém');
  const createNode = async (kind: string, code: string, parent?: string) => {
    await page.getByRole('combobox', { name: 'Tipo', exact: true }).first().selectOption({ label: kind });
    if (parent) await page.getByLabel('Dentro de').selectOption({ label: parent });
    else await page.getByLabel('Dentro de').selectOption('');
    await page.getByRole('textbox', { name: 'Código', exact: true }).first().fill(code);
    await page.getByRole('textbox', { name: 'Nome', exact: true }).fill(code);
    await page.getByRole('button', { name: 'Criar localização' }).click();
    await expect(page.getByText('Localização criada.')).toBeVisible();
  };
  await createNode('Zona', 'Z1');
  await createNode('Estante', 'R1', 'Z1');
  await createNode('Prateleira', 'P1', 'Z1/R1');
  await createNode('Cais de receção', 'REC');
  // Unsupported nesting is refused with a clear message.
  await page.getByRole('combobox', { name: 'Tipo', exact: true }).first().selectOption({ label: 'Zona' });
  await page.getByLabel('Dentro de').selectOption({ label: 'Z1/R1' });
  await page.getByRole('textbox', { name: 'Código', exact: true }).first().fill('BAD');
  await page.getByRole('textbox', { name: 'Nome', exact: true }).fill('BAD');
  await page.getByRole('button', { name: 'Criar localização' }).click();
  await expect(page.getByRole('alert')).toContainText('Não é suportado');

  // --- SKU with hostile description rendered as text
  await go(page, 'Artigos', 'Artigos');
  await page.getByRole('textbox', { name: 'Referência', exact: true }).fill('BRK-E2E');
  await page.getByRole('textbox', { name: 'Marca', exact: true }).fill('MarcaE2E');
  await page.getByLabel('Código de barras (EAN)').fill('5600000009999');
  await page.getByRole('textbox', { name: 'Descrição', exact: true }).fill('<img src=x onerror="window.__xss=1">Pastilhas');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(page.getByText('Artigo criado.')).toBeVisible();
  await expect(page.getByRole('cell', { name: '<img src=x onerror="window.__xss=1">Pastilhas' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();

  // --- family, article edit (family, minimum stock) and an equivalence not in stock
  await page.getByLabel('Nova família').fill('Travagem E2E');
  await page.getByRole('button', { name: 'Criar família' }).click();
  await expect(page.getByText('Família criada.')).toBeVisible();
  await page
    .getByRole('row', { name: /BRK-E2E/ })
    .getByRole('button', { name: 'Editar' })
    .click();
  const editor = page.getByRole('region', { name: 'Editar artigo' });
  await editor.getByLabel('Família').selectOption({ label: 'Travagem E2E' });
  await editor.getByLabel(/Stock mínimo/).fill('3');
  await editor.getByLabel('Margem (%)').fill('30');
  await editor.getByRole('button', { name: 'Guardar' }).click();
  await expect(editor.getByText('Artigo guardado.')).toBeVisible();
  await editor.getByLabel('Marca equivalente').fill('Original');
  await editor.getByLabel('Referência equivalente').fill('OE 123');
  await editor.getByRole('button', { name: 'Adicionar' }).click();
  await expect(editor.getByRole('cell', { name: 'Não existe em stock' })).toBeVisible();
  await shot(page, 'artigo');
  await expect(page.getByRole('row', { name: /BRK-E2E/ })).toContainText('Travagem E2E');

  // --- receiving with scanner input
  await go(page, 'Receção', 'Receção');
  await page.getByLabel('Novo fornecedor').fill('Fornecedor E2E');
  await page.getByRole('button', { name: 'Adicionar fornecedor' }).click();
  await expect(page.getByText('Fornecedor adicionado.')).toBeVisible();
  await page
    .getByLabel('Artigo previsto (vazio = não planeada)')
    .selectOption({ label: 'BRK-E2E · MarcaE2E · <img src=x onerror="window.__xss=1">Pastilhas' });
  await page.getByRole('textbox', { name: 'Quantidade prevista' }).fill('5');
  await page.getByLabel('Custo unitário s/ IVA (€)').fill('10');
  await expect(page.getByLabel('Fornecedor', { exact: true })).toHaveValue(/.+/); // the new supplier is preselected
  await page.getByRole('button', { name: 'Criar' }).click();
  await expect(page.getByText('Entrada criada.')).toBeVisible();
  await page.getByLabel('Cais de receção').selectOption({ label: 'REC (STAGING)' });
  await page.getByLabel('Quantidade por leitura').fill('4');
  const scan = page.getByLabel('Ler código de barras do artigo');
  await scan.fill('5600000009999');
  await scan.press('Enter');
  await expect(page.getByText('Recebido 4 × 5600000009999.')).toBeVisible();
  await page.getByRole('button', { name: 'Fechar receção' }).click();
  await expect(page.getByText(/faltas\/excessos registados/)).toBeVisible();
  // Cost 10 € + 30 % = 13,00 € + IVA 23 % = 15,99 €, shown to the administrator.
  await go(page, 'Artigos', 'Artigos');
  await expect(page.getByRole('row', { name: /BRK-E2E/ })).toContainText('15,99');
  await expect(page.getByRole('row', { name: /BRK-E2E/ })).toContainText('Fornecedor E2E');

  // --- putaway
  await go(page, 'Arrumação', 'Arrumação');
  await page.getByRole('button', { name: 'Arrumar' }).first().click();
  await page.getByLabel('Destino', { exact: true }).selectOption({ label: 'Z1/R1/P1 (SHELF)' });
  // Scan verification: a label from another location is refused, the right one accepted.
  await page.getByRole('textbox', { name: 'Ler etiqueta do destino' }).fill('REC');
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByRole('alert')).toContainText('não corresponde ao destino');
  await page.getByRole('textbox', { name: 'Ler etiqueta do destino' }).fill('P1');
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Arrumação registada.')).toBeVisible();

  // --- stock page shows 4 available units; accessibility of an operational screen
  await go(page, 'Stock', 'Stock');
  await expect(page.getByRole('row', { name: /BRK-E2E/ }).first()).toContainText('4');
  const a11y2 = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(a11y2.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  // --- quality block: quarantine 1 unit in place (audited; blocking needs no step-up)
  await page.getByRole('button', { name: 'BRK-E2E' }).click();
  const product = page.getByRole('dialog');
  await expect(product.getByRole('heading', { name: /BRK-E2E/ })).toBeVisible();
  await expect(product).toContainText('Fornecedor E2E'); // last supplier
  await expect(product).toContainText('15,99'); // sale price with IVA (administrator)
  await product.getByText(/por localização/).click();
  await product
    .getByRole('row', { name: /Disponível/ })
    .getByRole('button', { name: 'Estado' })
    .first()
    .click();
  await page.getByRole('textbox', { name: 'Quantidade' }).fill('1');
  await page.getByLabel('Novo estado').selectOption({ label: 'Quarentena' });
  await page.getByRole('textbox', { name: 'Motivo' }).fill('Embalagem danificada');
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Estado alterado.')).toBeVisible();
  const quarantined = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Quarentena', exact: true }) });
  await expect(quarantined).toHaveCount(1);
  await expect(quarantined).toContainText('1');

  // --- the same screen searches: by barcode, and nothing for an unknown reference
  await product.getByRole('button', { name: 'Fechar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const search = page.getByRole('searchbox', { name: 'Pesquisar referência, descrição ou código de barras' });
  await search.fill('5600000009999');
  await expect(page.getByRole('button', { name: 'BRK-E2E' })).toBeVisible();
  await search.fill('ZZZ-NADA');
  await expect(page.getByText('Nenhum artigo encontrado.')).toBeVisible();

  // --- Sales: a customer and an internal order that reserves the stock through the WMS
  await page.getByRole('link', { name: 'Menu principal' }).click();
  await page.getByRole('navigation', { name: 'Módulos', exact: true }).getByRole('link', { name: 'Vendas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Encomendas' })).toBeVisible();
  await go(page, 'Tabelas de preços', 'Tabelas de preços');
  await page.getByRole('textbox', { name: 'Nome da tabela' }).fill('Oficinas');
  await page.getByRole('textbox', { name: 'Desconto (%)' }).fill('10');
  await page.getByRole('button', { name: 'Criar tabela' }).click();
  await expect(page.getByText('Tabela criada.')).toBeVisible();
  await go(page, 'Clientes', 'Clientes');
  await page.getByRole('button', { name: 'Novo cliente' }).click();
  await page.getByRole('textbox', { name: 'Nome', exact: true }).fill('Oficina E2E');
  await page.getByRole('textbox', { name: 'NIF' }).fill('123456780');
  await page.getByRole('button', { name: 'Criar cliente' }).click();
  await expect(page.getByRole('alert')).toContainText('NIF inválido'); // check digit
  await page.getByRole('textbox', { name: 'NIF' }).fill('123456789');
  await page.getByLabel('Distrito / região').selectOption('Lisboa');
  await page.getByRole('textbox', { name: 'Cidade' }).fill('Lisboa');
  await page.getByLabel('Tabela de preços').selectOption({ label: 'Oficinas · 10 %' });
  await page.getByLabel('Faturação').selectOption('FATURA');
  await expect(page.getByRole('textbox', { name: 'Prazo de pagamento (dias)' })).toHaveValue('30');
  await page.getByRole('button', { name: 'Criar cliente' }).click();
  await expect(page.getByText('Cliente criado.')).toBeVisible();
  const card = page.getByRole('region', { name: 'Cliente Oficina E2E' });
  await expect(card).toContainText('Fatura · 30 dias');
  await expect(card).toContainText('Oficinas · 10 % desc.');
  await page.getByRole('textbox', { name: 'O que aconteceu' }).fill('Apresentação do catálogo');
  await page.getByRole('button', { name: 'Registar visita' }).click();
  await expect(page.getByText('Visita registada.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exportar dados do cliente' })).toBeVisible(); // RGPD, administrators
  await shot(page, 'cliente');
  await expect(page.getByText(/Apresentação do catálogo/).first()).toBeVisible();
  await go(page, 'Encomendas', 'Encomendas');
  await page.getByLabel('Cliente', { exact: true }).selectOption({ label: 'Oficina E2E · NIF 123456789' });
  await page.getByRole('textbox', { name: 'Procurar artigo' }).fill('BRK-E2E');
  await page.getByRole('button', { name: 'Adicionar' }).click();
  await page.getByRole('button', { name: 'Criar encomenda' }).click();
  await expect(page.getByText('Encomenda criada em rascunho.')).toBeVisible();
  const order = page.getByRole('region', { name: /^Encomenda ENC-/ });
  await expect(order).toContainText('14,39'); // 13,00 − 10 % = 11,70 + IVA 2,69
  await order.getByRole('button', { name: 'Confirmar e reservar stock' }).click();
  await expect(page.getByText(/Encomenda confirmada/)).toBeVisible();
  await expect(order).toContainText('Confirmada');
  await expect(order.getByRole('columnheader', { name: 'Reservado' })).toBeVisible();

  // --- Parts search (ADR-0041): identify a vehicle, cross-reference, cores and settings
  await go(page, 'Identificação', 'Identificação do veículo');
  const who = page.getByLabel('Cliente', { exact: true });
  await who.selectOption({ label: (await who.locator('option', { hasText: 'Oficina E2E' }).innerText()).trim() });
  await page.getByRole('textbox', { name: 'Matrícula ou VIN' }).fill('12 ab 34');
  await page.getByRole('button', { name: 'Identificar' }).click();
  const found = page.getByRole('region', { name: 'Resultado da identificação' });
  await expect(found).toContainText('Veículo não registado');
  await found.getByRole('textbox', { name: 'Marca', exact: true }).fill('Renault');
  await found.getByRole('textbox', { name: 'Modelo' }).fill('Clio');
  await found.getByRole('button', { name: 'Guardar veículo' }).click();
  await expect(found).toContainText('Veículo registado');
  await page.getByRole('button', { name: 'Identificar' }).click();
  await expect(found).toContainText('Veículo identificado');
  await expect(found).toContainText('Clio');
  await expect(page.getByRole('row', { name: /Registado à mão/ })).toContainText('Oficina E2E');
  await shot(page, 'identificacao');
  // From the identified vehicle to the parts, then a counter sale for that customer and vehicle.
  await found.getByRole('button', { name: 'Procurar peças para este veículo' }).click();
  await expect(page.getByRole('heading', { name: 'Pesquisa de peças', level: 1 })).toBeVisible();
  await page.getByRole('textbox', { name: 'Referência', exact: true }).fill('OE123');
  await page.getByRole('button', { name: 'Pesquisar' }).click();
  await expect(page.getByRole('region', { name: 'Referências cruzadas' })).toContainText('BRK-E2E');
  await expect(page.getByRole('row', { name: /BRK-E2E/ }).last()).toContainText('Stock baixo'); // 2 free, minimum 3
  await page
    .getByRole('row', { name: /BRK-E2E/ })
    .last()
    .getByRole('button', { name: 'Adicionar à encomenda' })
    .click();
  await expect(page.getByText(/Encomenda em preparação para 12-AB-34 Renault Clio: 1 artigo/)).toBeVisible();
  await shot(page, 'pesquisa');
  await page.getByRole('link', { name: 'Abrir a encomenda' }).click();
  await expect(page.getByText('Veículo: 12-AB-34 Renault Clio')).toBeVisible();
  await page.getByRole('button', { name: 'Venda ao balcão' }).click();
  await expect(page.getByText(/Venda ao balcão registada/)).toBeVisible();
  const counter = page.getByRole('region', { name: /^Encomenda ENC-/ });
  await expect(counter).toContainText('Confirmada');
  await expect(counter).toContainText('12-AB-34');
  await shot(page, 'venda-balcao');
  await go(page, 'Definições', 'Definições de vendas');
  await page.getByRole('checkbox', { name: /Opção 3/ }).check();
  await page.getByRole('button', { name: 'Guardar definições' }).click();
  await expect(page.getByText(/Definições guardadas/)).toBeVisible();
  await shot(page, 'definicoes');
  await go(page, 'Cascos', 'Cascos');
  await page.getByRole('textbox', { name: 'Procurar artigo para casco' }).fill('BRK-E2E');
  await page.getByRole('textbox', { name: 'Valor do casco (€)' }).fill('12,50');
  await page.getByRole('button', { name: 'Definir casco' }).click();
  await expect(page.getByText('Valor de casco guardado.')).toBeVisible();
  await expect(page.getByRole('row', { name: /BRK-E2E/ })).toContainText('12,50');
  // An order of that article charges the core; returning it with a partial credit (option 3 on).
  await go(page, 'Encomendas', 'Encomendas');
  await page.getByLabel('Cliente', { exact: true }).selectOption({ label: 'Oficina E2E · NIF 123456789' });
  await page.getByRole('textbox', { name: 'Procurar artigo' }).fill('BRK-E2E');
  await page.getByRole('button', { name: 'Adicionar' }).click();
  await page.getByRole('button', { name: 'Criar encomenda' }).click();
  const withCore = page.getByRole('region', { name: /^Encomenda ENC-/ });
  await expect(withCore).toContainText('Cascos (caução)');
  await expect(withCore).toContainText('29,77'); // 11,70 + 12,50 caução = 24,20 + IVA 5,57 (23 %)
  await withCore.getByRole('button', { name: 'Confirmar e reservar stock' }).click();
  await expect(withCore).toContainText('Confirmada');
  await go(page, 'Cascos', 'Cascos');
  await page
    .getByRole('row', { name: /BRK-E2E/ })
    .first()
    .getByRole('button', { name: 'Abrir' })
    .click();
  const deposit = page.getByRole('region', { name: /^Casco ENC-/ });
  await deposit.getByLabel('Resultado da inspeção').selectOption('PARTIAL');
  await deposit.getByRole('textbox', { name: 'Crédito (€)' }).fill('5');
  await deposit.getByRole('textbox', { name: 'Nota da inspeção' }).fill('Corpo amolgado');
  await deposit.getByRole('button', { name: 'Registar devolução' }).click();
  await expect(page.getByText('Devolução registada.')).toBeVisible();
  // All units back: the core leaves the "to return" list; it is still open on screen under "Todos".
  await page.getByLabel('Mostrar').selectOption('ALL');
  await expect(deposit).toContainText('Crédito parcial');
  await expect(page.getByRole('row', { name: /BRK-E2E/ }).first()).toContainText('Devolvido');
  await shot(page, 'cascos');
  const a11ySales = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(a11ySales.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  // --- logout ends the server session
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  const r = await page.request.get('/api/auth/session');
  expect(r.status()).toBe(401);
});

test('passkey: register with step-up, sign in with it, step up with it (virtual authenticator)', async ({ page }) => {
  test.setTimeout(180_000);
  // Chrome DevTools Protocol virtual authenticator: a real WebAuthn ceremony in the real browser.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  await page.goto('/#/entrar');
  await page.getByRole('textbox', { name: 'E-mail' }).fill(email);
  await page.getByRole('textbox', { name: 'Palavra-passe' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel(/Código da aplicação/).fill(await freshCode());
  await page.getByRole('button', { name: 'Verificar' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();

  await go(page, 'A minha conta', 'A minha conta');
  const a11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(a11y.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  // Registration demands a fresh step-up (TOTP, since no passkey exists yet).
  await page.getByLabel('Nome da nova chave').fill('Chave E2E');
  await page.getByRole('button', { name: 'Registar chave de acesso' }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirmar identidade' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Código de 6 dígitos' }).fill(await freshCode());
  await dialog.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Chave de acesso registada.')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Chave E2E' })).toBeVisible();

  // Sign out, then sign in with password + passkey (no TOTP).
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await page.getByRole('textbox', { name: 'E-mail' }).fill(email);
  await page.getByRole('textbox', { name: 'Palavra-passe' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Usar chave de acesso' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();

  // Accessibility sweep: every screen reachable from the navigation passes axe (WCAG 2.2 AA tags),
  // first the ERP level (home and company administration), then the Armazém module.
  const sweep = async (minimum: number) => {
    const links = await page.getByRole('navigation', { name: 'Principal' }).getByRole('link').allInnerTexts();
    expect(links.length).toBeGreaterThanOrEqual(minimum);
    for (const name of links) {
      await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name, exact: true }).click();
      await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: /A carregar/ })).toHaveCount(0); // loaded
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(r.violations.map((v) => `${name} → ${v.id}: ${v.help} @ ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`)).toEqual([]);
    }
  };
  await sweep(4);
  await page.getByRole('navigation', { name: 'Módulos', exact: true }).getByRole('link', { name: 'Armazém' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Stock' })).toBeVisible();
  await sweep(13);
  // Back to the ERP level from the module, then the Vendas module.
  await page.getByRole('link', { name: 'Menu principal' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Vendas' })).toBeVisible(); // Sales figures (ADR-0042)
  await shot(page, 'inicio');
  await page.getByRole('navigation', { name: 'Módulos', exact: true }).getByRole('link', { name: 'Vendas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Encomendas' })).toBeVisible();
  await sweep(7);

  // Step-up with the passkey: regenerate recovery codes.
  await go(page, 'A minha conta', 'A minha conta');
  await page.getByRole('button', { name: 'Gerar novos códigos' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Usar chave de acesso' }).click();
  await expect(page.getByRole('list', { name: 'Novos códigos de recuperação' }).getByRole('listitem')).toHaveCount(10);
  await expect(page.getByRole('cell', { name: 'Esta sessão' })).toBeVisible();
});
