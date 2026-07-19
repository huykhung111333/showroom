import AxeBuilder from "@axe-core/playwright";

// The accessibility acceptance bar is "no NEW critical/serious violations", not a
// zero-violation site — moderate/minor findings are out of scope here and
// left for a dedicated a11y pass.
const SEVERE_IMPACTS = ["critical", "serious"];

export async function assertNoSeriousA11yViolations(page, { exclude = [] } = {}) {
  // Let CSS transitions/entrance animations (e.g. the ~180ms toast fade-in)
  // settle first — axe reads live computed styles, so scanning mid-fade can
  // catch a transient, partial-opacity color blend that isn't the color
  // anyone actually reads once the UI is at rest.
  await page.waitForTimeout(250);
  let builder = new AxeBuilder({ page });
  for (const selector of exclude) builder = builder.exclude(selector);
  const results = await builder.analyze();
  const severe = results.violations.filter((violation) => SEVERE_IMPACTS.includes(violation.impact));
  if (severe.length === 0) return;
  const details = severe
    .map((violation) => {
      const nodeInfo = violation.nodes.map((node) => `    ${node.target.join(" ")} :: ${node.failureSummary}`).join("\n");
      return `- ${violation.id} (${violation.impact}): ${violation.help} [${violation.nodes.length} node(s)]\n${nodeInfo}`;
    })
    .join("\n");
  throw new Error(`axe found ${severe.length} critical/serious violation(s):\n${details}`);
}
