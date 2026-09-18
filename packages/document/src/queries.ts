import { z } from "zod";

export const sqlDefinitionSchema = z.object({
  kind: z.literal("sql"),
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
export const mcpDefinitionSchema = z.object({
  kind: z.literal("mcp"),
  connectionId: z.string(),
  tool: z.string(),
  arguments: z.string(),
  transformation: z.string(),
});
export const mcpRunSchema = mcpDefinitionSchema.extend({
  connectionId: z.string().min(1),
  tool: z.string().min(1),
  fetchedAt: z.string().datetime(),
  completedAt: z.string().datetime(),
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
export const queryRunSchema = z.union([
  sqlRunSchema,
  graphqlRunSchema,
  mcpRunSchema,
]);
export const datasetQuerySchema = z.union([
  mcpDefinitionSchema.extend({ lastRun: mcpRunSchema.optional() }),
  sqlDefinitionSchema.extend({ lastRun: sqlRunSchema.optional() }),
  graphqlDefinitionSchema.extend({ lastRun: graphqlRunSchema.optional() }),
]);
export type SQLDatasetQuery = z.infer<typeof sqlDefinitionSchema> & {
  lastRun?: z.infer<typeof sqlRunSchema>;
};
export type GraphQLDatasetQuery = z.infer<typeof graphqlDefinitionSchema> & {
  lastRun?: z.infer<typeof graphqlRunSchema>;
};
export type MCPDatasetQuery = z.infer<typeof mcpDefinitionSchema> & {
  lastRun?: z.infer<typeof mcpRunSchema>;
};
export type DatasetQuery =
  SQLDatasetQuery | GraphQLDatasetQuery | MCPDatasetQuery;
