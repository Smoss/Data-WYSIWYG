import { DataFrame } from "@data-wysiwyg/data";
import { createSource, createWidget, type DashboardDocument } from "@data-wysiwyg/document";
import gdp from "./us-gdp.json";

export function gdpDocument(): DashboardDocument {
  const source = createSource("U.S. GDP · annual", DataFrame.fromRecords(
    gdp.observations.map(({ year, gdpBillions }) => ({
      Year: year,
      "GDP (trillions USD)": gdpBillions / 1000,
    })),
  ).toJSON());
  const chart = createWidget("area", source.id);
  Object.assign(chart, {
    title: "U.S. GDP over time · nominal",
    x: "c0", y: "c1", xLabel: "Year", yLabel: "Trillions of USD",
    color: "#0d9488", legend: false,
    layout: { x: 0, y: 0, w: 12, h: 8 },
  });
  const years = createWidget("range-filter", source.id);
  Object.assign(years, {
    title: "Explore a period · year range",
    filter: { column: "c0" },
    layout: { x: 0, y: 8, w: 12, h: 4 },
  });
  return { version: 1, datasets: [source], widgets: [chart, years] };
}
