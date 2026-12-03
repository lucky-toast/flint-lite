import { shops } from "../src/core/data/shop";
import { templates } from "../src/core/data/templates";
import { validateTemplate } from "../src/core/liquid";

let failed = false;

for (const shop of shops) {
  for (const template of templates) {
    const result = validateTemplate(template.source, shop);
    if (result.ok) {
      console.log(`${shop.name} / ${template.name}: OK (valid against all ${shop.orders.length} orders)`);
    } else {
      console.log(`${shop.name} / ${template.name}: FAILED - ${result.error}`);
      failed = true;
    }
  }
}

if (failed) {
  process.exit(1);
}
