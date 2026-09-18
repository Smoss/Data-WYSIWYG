import type {
  Connector,
  GraphQLConnector,
  MCPConnector,
} from "@data-wysiwyg/data";

export interface SQLConnection {
  kind: "sql";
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
export interface MCPConnection {
  kind: "mcp";
  id: string;
  name: string;
  connector: MCPConnector;
}
export type Connection = SQLConnection | GraphQLConnection | MCPConnection;

export function connectionError(connections: readonly Connection[]) {
  const ids = new Set<string>();
  for (const connection of connections) {
    if (!connection.id || ids.has(connection.id))
      return "Connections must have unique, non-empty IDs.";
    ids.add(connection.id);
  }
}

/** Group host connections for the typed editors without changing them. */
export function groupConnections(connections: readonly Connection[]) {
  const sql: SQLConnection[] = [];
  const graphql: GraphQLConnection[] = [];
  const mcp: MCPConnection[] = [];
  for (const connection of connections) {
    switch (connection.kind) {
      case "sql":
        sql.push(connection);
        break;
      case "mcp":
        mcp.push(connection);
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
  return { sql, graphql, mcp, error: connectionError(connections) };
}
