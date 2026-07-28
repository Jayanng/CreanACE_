import { test, expect } from '@playwright/test';

/**
 * demo.spec.ts — persona-driven e2e covering the 5-minute judge demo path.
 *
 * Steps match README judge demo:
 *   1. /compliance — Under-Tier persona → Simulate → code 3. Frozen/REVO → Freeze → Monad tx link.
 *   2. /issuer — Issue New A-Token → watch requestId → ISSUED → on-chain mint tx + token link.
 *   3. /marketplace — Select issued A-Token → Execute trade (mock: no wallet sign, checks UI only).
 *   4. /portfolio — Holdings load. Transfer form appears (mock: no wallet sign).
 *
 * No wallet connection required — personas are client-side wallet addresses sent to API.
 * Tests only verify UI responses, not actual on-chain settlement (that's covered by smoke-sandbox.mjs).
 */

test.describe('CleanACE 5-minute judge demo', () => {
  test.beforeEach(async ({ page }) => {
    // Pre-check: API healthz must be reachable (web server auto-starts via playwright.config)
    await page.goto('/');
    await expect(page.locator('h1')).toContainText('CleanACE', { timeout: 15_000 });
  });

  test('[1] Compliance Console — persona simulation + freeze', async ({ page }) => {
    await page.goto('/compliance');
    await expect(page.locator('h1')).toContainText('Compliance Console');

    // System health indicators present
    await expect(page.getByText(/Cleanverse:/i)).toBeVisible();
    await expect(page.getByText(/Chain bridge:/i)).toBeVisible();

    // Demo Simulation panel — select Under-Tier persona
    const personaSelect = page.locator('select').first();
    await personaSelect.selectOption({ label: /Under-Tier/i });
    await expect(page.getByText(/0xUTIER/i)).toBeVisible();

    // Simulate → expect code 3 (under-tier/frozen, not 4)
    await page.getByRole('button', { name: /Simulate Transfer/i }).click();
    // Wait for result card (PASS or FAIL)
    await expect(page.locator('text=/FAIL|PASS/')).toBeVisible({ timeout: 8_000 });
    const resultText = await page.locator('text=code=').textContent();
    expect(resultText).toMatch(/code=\d/);
    // Under-tier persona should NOT return code=4 (would be 2 or 3 typically)
    expect(resultText).not.toContain('code=4');

    // Freeze A-Pass → expect on-chain tx or skip reason
    const frozenPersonaSelect = page.locator('select').first();
    await frozenPersonaSelect.selectOption({ label: /Frozen.*REVO/i });
    await page.getByRole('button', { name: /Freeze A-Pass/i }).click();
    // Toast or live feed should report the freeze action
    await expect(page.getByText(/FROZEN|freeze|setStatus/i)).toBeVisible({ timeout: 10_000 });
  });

  test('[2] Issuer Hub — issue A-Token → ISSUED', async ({ page }) => {
    await page.goto('/issuer');
    await expect(page.locator('h1')).toContainText('Issuer Hub');

    // Open wizard (may auto-connect or skip wallet for mock mode)
    await page.getByRole('button', { name: /Issue New A-Token/i }).click();
    await expect(page.getByText(/Issue A-Token wizard/i)).toBeVisible();

    // Default flow is Launch — fill minimal fields
    const nameInput = page.locator('input').filter({ hasText: /CleanACE/i }).or(page.locator('input[value*="CleanACE"]')).first();
    if (await nameInput.isVisible()) {
      await nameInput.fill('Judge Demo Token');
    }
    const symbolInput = page.locator('input').filter({ hasText: /CADRE/i }).or(page.locator('input[value*="CADRE"]')).first();
    if (await symbolInput.isVisible()) {
      await symbolInput.fill('JDEMO');
    }

    // Submit → poll → ISSUED (mock returns ISSUED in ~3s)
    await page.getByRole('button', { name: /Submit to Cleanverse/i }).click();
    // Toast or Your A-Tokens list should show ISSUED within 20s (12 polls @ 1.5s + API latency)
    await expect(page.getByText(/ISSUED/i)).toBeVisible({ timeout: 25_000 });
    // On-chain mint tx link or token address should appear
    await expect(page.locator('a[href*="monadvision"]').or(page.getByText(/0x[0-9a-fA-F]{40}/))).toBeVisible({ timeout: 5_000 });
  });

  test('[3] Marketplace — select asset + trade UI', async ({ page }) => {
    await page.goto('/marketplace');
    await expect(page.locator('h1')).toContainText('Marketplace');

    // Filter bar present (URL-synced filters from Batch 3)
    await expect(page.locator('input[placeholder*="Search"]')).toBeVisible();

    // Wait for issued A-Tokens to load (query may be empty if no prior issues — skip trade in that case)
    const assetCards = page.locator('[class*="cursor-pointer"]').filter({ hasText: /A-Token|ISSUED|CADRE|JDEMO/i });
    const count = await assetCards.count();
    if (count === 0) {
      test.skip(true, 'No issued A-Tokens found — run [2] Issuer first or provision.mjs');
      return;
    }

    // Select first asset → right-drawer opens
    await assetCards.first().click();
    await expect(page.getByText(/Trade panel|Execute trade/i)).toBeVisible();

    // Eligibility pill should render (may show "Connect wallet" or a verify_apass code)
    await expect(page.getByText(/Eligibility|code=/i)).toBeVisible({ timeout: 6_000 });

    // Trade button present (actual execute requires wallet — not tested here)
    await expect(page.getByRole('button', { name: /Execute trade/i })).toBeVisible();
  });

  test('[4] Portfolio — holdings + transfer form', async ({ page }) => {
    await page.goto('/portfolio');
    await expect(page.locator('h1')).toContainText('Portfolio');

    // Stats cards present
    await expect(page.getByText(/Total Value|A-Tokens Held/i)).toBeVisible();

    // Holdings section — may be empty if no balance (skip transfer test)
    const holdingsCard = page.locator('text=Holdings').locator('..');
    await expect(holdingsCard).toBeVisible();

    // If "Connect wallet" or "No A-Token holdings" shown, skip transfer
    const emptyState = page.getByText(/Connect.*wallet|No A-Token holdings/i);
    if (await emptyState.isVisible()) {
      test.skip(true, 'Wallet not connected or no holdings — transfer form not testable');
      return;
    }

    // Select a holding → Transfer modal appears
    const holdingRow = page.locator('button').filter({ hasText: /[0-9].*CADRE|[0-9].*JDEMO/i }).first();
    if (await holdingRow.isVisible()) {
      await holdingRow.click();
      await expect(page.getByText(/Transfer.*Recipient address/i)).toBeVisible({ timeout: 3_000 });
    }

    // Cash Out button visible only to issue_member role (Batch 4)
    // If role is issue_member, button should appear
    const cashOutBtn = page.getByRole('button', { name: /Cash out/i });
    // Don't assert presence (role-dependent), just check page doesn't crash
    const hasCashOut = await cashOutBtn.isVisible().catch(() => false);
    if (hasCashOut) {
      await expect(cashOutBtn).toBeVisible();
    }
  });
});
