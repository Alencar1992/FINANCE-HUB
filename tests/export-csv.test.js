import { expect, it } from "vitest";
import { exportCsv } from "../src/lib/export-csv";

it("neutraliza fórmulas no texto exportado e preserva números negativos reais", () => {
  const result = exportCsv([{ store: '  =HYPERLINK("x")', gift_recipient: "@ana", image_credit: "\t=SUM(1)", amount: -42, description: "Produto; A" }]);
  expect(result).toContain(`"'  =HYPERLINK(""x"")";"'@ana";"'\t=SUM(1)";"-42";"Produto; A"`);
});
