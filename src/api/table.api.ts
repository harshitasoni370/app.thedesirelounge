import { apiClient } from "./axiosClient";
import { unwrapToArray } from "./normalize";

interface TableApiRecord {
	tableId?: string;
	uidTableId?: string;
	id?: string;
	tableCode?: string;
	tableName?: string;
	tableNo?: string | number;
	tableNumber?: string | number;
}

export interface TableOption {
	id: string;
	name: string;
	code: string;
}

function normalizeTableLabel(value: string): string {
	return value.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^table/, "");
}

export function findMatchingTable(
	tables: TableOption[],
	tableId: string,
	tableLabel: string,
): TableOption | undefined {
	return tables.find((table) => table.id === tableId) ||
		tables.find((table) =>
			[table.name, table.code].some(
				(value) => value && normalizeTableLabel(value) === normalizeTableLabel(tableLabel),
			),
		);
}

export async function fetchTables(branchId: string, signal?: AbortSignal): Promise<TableOption[]> {
	const res = await apiClient.get("/Table/GetTableList", { params: { branchId }, signal });
	return unwrapToArray<TableApiRecord>(res.data)
		.map((record) => {
			const id = String(record.tableId ?? record.uidTableId ?? record.id ?? "");
			const code = String(record.tableNo ?? record.tableNumber ?? record.tableCode ?? "").trim();
			const name = code || String(record.tableName ?? "").trim();
			return { id, name, code };
		})
		.filter((table) => table.id && table.name);
}
