import assert from "node:assert/strict";
import { parseHtmlSeasonalNightlyPrices } from "../lib/external-villa-page-scrape";
import { toDateKey } from "../lib/villa-period-calendar";

const html = `
<section>
  <h3>Haftalık Fiyatlar</h3>
  <article>
    <div>1 Nisan - 30 Nisan 2027</div>
    <span>10.000 ₺</span><span>/</span><span>Gecelik</span>
    <span>70.000 ₺</span><span>/</span><span>Haftalık</span>
  </article>
  <article>
    <div>1 Mayıs - 31 Mayıs 2027</div>
    <span>12.857 ₺</span><span>/</span><span>Gecelik</span>
    <span>89.999 ₺</span><span>/</span><span>Haftalık</span>
  </article>
  <article>
    <div>1 Haziran - 30 Haziran 2027</div>
    <span>17.143 ₺</span><span>/</span><span>Gecelik</span>
  </article>
</section>
`;

const periods = parseHtmlSeasonalNightlyPrices(html);
assert.equal(periods.length, 3);
assert.equal(toDateKey(periods[0]!.startDate), "2027-04-01");
assert.equal(toDateKey(periods[0]!.endDate), "2027-04-30");
assert.equal(periods[0]!.nightlyPrice, 10000);
assert.equal(periods[0]!.weeklyPrice, 70000);
assert.equal(toDateKey(periods[1]!.startDate), "2027-05-01");
assert.equal(periods[1]!.nightlyPrice, 12857);
assert.equal(toDateKey(periods[2]!.startDate), "2027-06-01");
assert.equal(periods[2]!.nightlyPrice, 17143);

const compact =
  "1 Temmuz - 31 Ağustos 2027 20.714 ₺ / Gecelik 1 Eylül - 30 Eylül 2027 17.143 ₺ / Gecelik";
const compactPeriods = parseHtmlSeasonalNightlyPrices(`<p>${compact}</p>`);
assert.equal(compactPeriods.length, 2);
assert.equal(compactPeriods[0]!.nightlyPrice, 20714);
assert.equal(toDateKey(compactPeriods[1]!.startDate), "2027-09-01");

console.log("smoke-html-seasonal-nightly-prices: OK");
