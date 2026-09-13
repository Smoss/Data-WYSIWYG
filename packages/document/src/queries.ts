import { z } from "zod";

export const sqlDefinitionSchema = z.object({
  kind: z.literal("sql").optional(),
  connectionId: z.string(),
  sql: z.string(),
});
export const graphqlDefinitionSchema = z.object({
  kind: z.literal("graphql"),
  connectionId: z.string(),
  query: z.string(),
  variables: z.string(),
  operationName: z.string().optional(),
  transformation: z.string(),
});
export const sqlRunSchema = sqlDefinitionSchema.extend({
  connectionId: z.string().min(1),
  sql: z.string().min(1),
  completedAt: z.string().datetime(),
});
export const graphqlRunSchema = graphqlDefinitionSchema.extend({
  connectionId: z.string().min(1),
  query: z.string().min(1),
  fetchedAt: z.string().datetime(),
  completedAt: z.string().datetime(),
});
export const queryRunSchema = z.union([sqlRunSchema, graphqlRunSchema]);
export const datasetQuerySchema = z.union([
  sqlDefinitionSchema.extend({ lastRun: sqlRunSchema.optional() }),
  graphqlDefinitionSchema.extend({ lastRun: graphqlRunSchema.optional() }),
]);
export type SQLDatasetQuery = z.infer<typeof sqlDefinitionSchema> & {
  lastRun?: z.infer<typeof sqlRunSchema>;
};
export type GraphQLDatasetQuery = z.infer<typeof graphqlDefinitionSchema> & {
  /** SQL is never present; retained in the union for source compatibility. */
  sql?: never;
  lastRun?: z.infer<typeof graphqlRunSchema> & { sql?: never };
};
export type DatasetQuery = SQLDatasetQuery | GraphQLDatasetQuery;
