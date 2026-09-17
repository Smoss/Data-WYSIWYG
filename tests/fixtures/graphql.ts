import type {
  DashboardDocument,
  GraphQLDatasetQuery,
} from "@data-wysiwyg/document";
export const graphqlDefinition: GraphQLDatasetQuery = {
  kind: "graphql",
  connectionId: "gql",
  query: "query Sales { sales { id } }",
  variables: "{}",
  transformation:
    'return { columns: [{id:"id", name:"ID", type:"string"}], rowIds: [], values: {id: []} };',
};
export function graphqlDocument(): DashboardDocument {
  return {
    version: 1,
    widgets: [],
    datasets: [
      {
        id: "graphql",
        name: "GraphQL query",
        kind: "source",
        data: {
          columns: [{ id: "id", name: "ID", type: "string" }],
          rowIds: [],
          values: { id: [] },
        },
        query: {
          ...graphqlDefinition,
          variables: "{ unfinished draft",
          lastRun: {
            ...graphqlDefinition,
            fetchedAt: "2026-09-13T12:00:00.000Z",
            completedAt: "2026-09-13T12:01:00.000Z",
          },
        },
      },
    ],
  };
}
