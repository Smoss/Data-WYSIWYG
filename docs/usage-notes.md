# Usage notes: GDP, population, and GDP per capita

These notes describe one observed session using Computer Use to operate the local Data WYSIWYG editor. They are qualitative observations, not a broad usability study.

## Task and outcome

Starting with the existing U.S. GDP dashboard, I imported annual population data, created a population chart, joined the two datasets by Year, and created a calculated GDP-per-capita column and chart. The dashboard was exported through the UI and left in preview mode.

All editor interactions in this session used Computer Use. Research and preparation of the population CSV happened outside the editor; the app did not fetch the FRED series itself.

## Workflow used

1. Uploaded a CSV containing Year and Population (thousands).
2. Reviewed the import preview: 97 rows, two numeric columns, covering 1929–2025.
3. Selected the population dataset and added a line chart. Changed its Y field from the default Year to Population (thousands), then set its title, axis labels, width, and height.
4. Selected GDP and created a derived dataset named **U.S. GDP per capita · joined by year**.
5. Added an inner join with population, using Year as both the left and right key. The join returned all 97 years.
6. Added a numeric derived column named **GDP per capita (USD)** with this expression:

   `(GDP (trillions USD) / Population (thousands)) * 1,000,000,000`

7. Created a line chart using Year and the calculated column.
8. Inspected the joined table, including the final year, then exported the document and opened preview.

The 2025 row showed GDP of 30.762099 trillion USD, population of 341,944 thousand, and GDP per capita of 89,962.38857824673 USD. This is nominal GDP per person, not adjusted for inflation.

Sources: [GDP, BEA via FRED (GDPA)](https://fred.stlouisfed.org/series/GDPA) and [population, BEA via FRED (B230RC0A052NBEA)](https://fred.stlouisfed.org/series/B230RC0A052NBEA). The population series is an annual average and includes resident population plus armed forces overseas.

## What worked well

- The import preview made row counts and inferred types easy to check before adding data.
- Source datasets, derived datasets, and chart bindings were available in the same workspace.
- The join controls exposed both keys and the join type explicitly.
- The calculated table made it possible to verify the formula against the original values.
- Chart titles, fields, units, and dimensions could be configured through controls without writing application code.
- Preview displayed all three charts, and document export provided a way to retain the work.

## Friction observed

### Chart defaults selected Year for both axes

Both new line charts initially used Year as their Y field. Because Year is numeric, this produced a valid-looking chart of the wrong quantity. I explicitly selected Population (thousands) and GDP per capita (USD), respectively.

Suggested improvement: when another numeric measure exists, prefer a Y field different from X. Treat a likely year column as a time dimension when choosing defaults, while keeping manual selection available.

### A simple formula required several nested controls

To express the per-capita calculation, I configured a multiplication operation, a nested division operation, two column references, and a numeric literal. It worked, but following the expression across repeated “Expression,” “Operator,” and “Column” controls was cumbersome.

Suggested improvement: show a readable formula preview alongside the structured editor. Give nested operands distinct labels, such as “Left operand” and “Right operand.” A future text-entry mode could complement the existing builder.

### Recalculation briefly resembled a broken document

During updates, dataset counts briefly became dashes, the derived table sometimes showed zero rows or no columns, and chart field selectors temporarily displayed “Missing” followed by column identifiers. Completed calculations recovered correctly in this session.

Suggested improvement: retain the last valid schema and preview while indicating that recalculation is in progress. Distinguish a pending result from a confirmed missing field or an actual empty dataset.

### Configuration and charts required substantial scrolling

The derived table appeared above the pipeline editor, and the nested expression made the page longer. Full-width charts were stacked below the existing GDP chart and year-range control. I used numeric width and height fields to size the charts and scrolled to inspect the final results.

Suggested improvement: keep the active inspector accessible while scrolling, offer a compact table preview or collapsible sections, and provide a simple way to arrange related charts together.

### Numeric output was harder to read than necessary

The derived table and chart tooltip displayed long decimal values, including floating-point artifacts in some GDP values. For example, the 2025 per-capita value appeared as 89,962.38857824673 rather than a formatted dollar amount.

Suggested improvement: support display formatting for currency, thousands separators, and decimal precision without changing stored values.

### Saving required an explicit export

The page stated that work was not saved automatically. I used Export document at the end. This is consistent with the project's host-managed persistence model, but a user needs to notice and understand that requirement.

Suggested improvement: in the example host, provide a clearer save/export status and explain how to reopen an exported document. Keep persistence decisions in the host application.

## Computer Use observations

- Most controls were discoverable through accessibility names, and the file chooser supported importing the prepared CSV.
- Some visible form labels were available as accessible combobox names but did not resolve through a label-based lookup. Switching to role-and-name selection worked.
- Repeated names in the expression builder required positional selection of controls. Distinct operand labels would help both assistive technology and automation.
- The upload interaction took an unusually long time in this session. The available evidence does not establish whether the delay came from the app, the file chooser, or the automation layer.

## Suggested priority

1. Improve default X/Y field selection to reduce plausible but incorrect charts.
2. Add a readable expression preview and distinct operand labels.
3. Preserve valid schema and results during recalculation.
4. Add numeric display formatting and reduce configuration scrolling.
5. Clarify the example host's save/export flow.

These are recommendations from the session; no implementation changes are implied by this document.
