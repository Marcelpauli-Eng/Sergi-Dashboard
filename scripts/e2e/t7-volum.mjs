/**
 * La pantalla con años de uso: arrancar con E2E_VOLUM=1 (120 pestañas, 500
 * comandas más en el mes). Mide cuánto tarda cada pantalla y si algo falla.
 *
 *   E2E_VOLUM=1 scripts/e2e/arrencar.sh && node scripts/e2e/t7-volum.mjs
 */
import { obrir, pas, login, targeta, esperaSync, filaDe, nota, COL, resum, tancarAvisos, inici } from "./comu.mjs";
const { browser, page } = await obrir();
const temps = async (nom, fn, max) => {
  const t0 = Date.now();
  await fn();
  const s = (Date.now() - t0) / 1000;
  nota(s > max ? "BUG" : "OK", `${nom}: ${s.toFixed(1)} s${s > max ? ` (més de ${max} s)` : ""}`);
};

await pas(page, "entrar i veure Avui", async () => {
  await temps("de l'inici de sessió a Avui", async () => {
    await login(page);
    await tancarAvisos(page);
    await page.getByText("Ruta d'avui").first().waitFor({ timeout: 30000 });
  }, 8);
  const parades = await page.getByRole("button", { name: "Entregat" }).count();
  nota("INFO", `${parades} parades a Avui`);
});

await pas(page, "entregar-ne una enmig de tantes", async () => {
  const t = targeta(page, "MARIA SOLER");
  await temps("entregar i que es vegi", async () => {
    await t.getByRole("button", { name: "Entregat" }).first().click();
    await t.getByPlaceholder("0,00").fill("10");
    await t.getByRole("button", { name: "Entregat" }).first().click();
    await page.getByText(/MARIA SOLER · entregada/).first().waitFor({ timeout: 15000 });
  }, 3);
  await esperaSync(page, 3000);
  if (filaDe("doc-oficina", "DIC 26", "C26110001")?.[COL("Estat de l'entrega")] !== "Entregat") nota("BUG", "amb volum, l'entrega no arriba a la fulla");
});

await pas(page, "menú de fulls amb 120 pestanyes", async () => {
  await inici(page);
  await page.getByRole("button", { name: "Menú" }).click();
  await page.waitForTimeout(1500);
  const n = await page.locator("ul.grid li").count();
  nota(n === 13 ? "OK" : "BUG", `${n} caselles al menú (12 mesos + crear el següent)`);
  await page.getByRole("button", { name: "Menú" }).click();
});

await pas(page, "Calendari", async () => {
  await inici(page);
  await temps("obrir el calendari", async () => {
    await page.getByRole("button", { name: /Calendari/ }).first().click();
    await page.getByText(/Bossa · Winkaplast/).first().waitFor({ timeout: 20000 });
  }, 4);
});

await pas(page, "cercador", async () => {
  await inici(page);
  await temps("cercar VOLUM 499", async () => {
    await page.getByRole("button", { name: "Cercar comandes" }).first().click();
    await page.getByPlaceholder(/Cerca per comanda/).fill("VOLUM 499");
    await page.getByRole("button", { name: /VOLUM 499/ }).first().waitFor({ timeout: 10000 });
  }, 2);
  await page.keyboard.press("Escape");
});

await pas(page, "Historial", async () => {
  await inici(page);
  await temps("obrir l'historial", async () => {
    await page.getByRole("button", { name: /Historial/ }).first().click();
    await page.getByText("Entregats").first().waitFor({ timeout: 20000 });
  }, 4);
});

await pas(page, "Informes (compara mesos)", async () => {
  await inici(page);
  await temps("obrir els informes", async () => {
    await page.getByRole("button", { name: /Informes/ }).first().click();
    await page.waitForLoadState("networkidle");
  }, 8);
  const txt = await page.locator("body").innerText();
  const e = txt.match(/.{0,60}(429|quota|No s'ha pogut|error).{0,80}/i);
  if (e) nota("BUG", `a informes surt: ${e[0]}`);
});

await pas(page, "Factures (500 comandes per mirar)", async () => {
  await inici(page);
  await temps("obrir 'Generar factura'", async () => {
    await page.getByRole("button", { name: /Factures/ }).first().click();
    await page.getByRole("button", { name: "Generar factura" }).click({ timeout: 20000 });
    await page.getByRole("button", { name: /Emetre factura/ }).waitFor({ timeout: 20000 });
  }, 5);
});

resum();
await browser.close();
