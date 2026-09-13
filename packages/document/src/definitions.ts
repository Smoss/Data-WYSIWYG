import { aggregateOps } from "@data-wysiwyg/data";
export const chartWidgetTypes = ["bar", "line", "area", "scatter"] as const;
export const filterWidgetTypes = ["category-filter", "range-filter"] as const;
export const widgetTypes = [
  ...chartWidgetTypes,
  "kpi",
  "table",
  ...filterWidgetTypes,
] as const;
export type WidgetType = (typeof widgetTypes)[number];
export type FilterWidgetType = (typeof filterWidgetTypes)[number];
export const isFilterWidgetType = (
  type: WidgetType,
): type is FilterWidgetType =>
  (filterWidgetTypes as readonly string[]).includes(type);
export const widgetAggregations = ["none", ...aggregateOps] as const;
export type WidgetAggregation = (typeof widgetAggregations)[number];
export const MAX_CHART_MARKS = 5000;
export const MAX_FILTER_CATEGORIES = 5000;
export const TABLE_PREVIEW_ROWS = 200;
export const CANVAS_COLUMNS = 12;
export const MIN_WIDGET_WIDTH = 1;
export const MIN_WIDGET_HEIGHT = 2;
export function isValidLayout(layout: {
  x: number;
  y: number;
  w: number;
  h: number;
}): boolean {
  return (
    Object.values(layout).every(Number.isInteger) &&
    layout.x >= 0 &&
    layout.y >= 0 &&
    layout.w >= MIN_WIDGET_WIDTH &&
    layout.h >= MIN_WIDGET_HEIGHT &&
    layout.x + layout.w <= CANVAS_COLUMNS
  );
}
