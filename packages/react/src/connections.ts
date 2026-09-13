import type { Connector, GraphQLConnector } from "@data-wysiwyg/data";

/** Omitted kind is accepted for compatibility with existing SQL hosts. */
export interface SQLConnection {
  kind?: "sql";
  id: string;
  name: string;
  connector: Connector;
}
export interface GraphQLConnection {
  kind: "graphql";
  id: string;
  name: string;
  connector: GraphQLConnector;
}
export type Connection = SQLConnection | GraphQLConnection;
export type NormalizedSQLConnection = SQLConnection & { kind: "sql" };

export function connectionError(connections: readonly Connection[]) {
  const ids = new Set<string>();
  for (const connection of connections) {
    if (!connection.id || ids.has(connection.id))
      return "Connections must have unique, non-empty IDs.";
    ids.add(connection.id);
  }
}

/** Normalize the public host input before passing connections to typed editors. */
export function normalizeConnections(connections: readonly Connection[]) {
  const sql: NormalizedSQLConnection[] = [];
  const graphql: GraphQLConnection[] = [];
  for (const connection of connections) {
    switch (connection.kind) {
      case undefined:
      case "sql":
        sql.push({ ...connection, kind: "sql" });
        break;
      case "graphql":
        graphql.push(connection);
        break;
      default: {
        const unsupported: never = connection;
        throw new Error(`Unsupported connection kind: ${String(unsupported)}`);
      }
    }
  }
  return { sql, graphql, error: connectionError(connections) };
}
