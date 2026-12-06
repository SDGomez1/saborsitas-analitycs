import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { TableHead } from "./ui/table";

export default function ProductSortHeader({ column, children, sort, onSort }) {
  const active = sort.key === column;
  const direction = active && sort.direction === "asc" ? "desc" : "asc";
  const Icon = active
    ? sort.direction === "asc"
      ? ArrowUp
      : ArrowDown
    : ArrowUpDown;
  return (
    <TableHead
      scope="col"
      aria-sort={
        active
          ? sort.direction === "asc"
            ? "ascending"
            : "descending"
          : "none"
      }
    >
      <button
        type="button"
        className="product-sort-button"
        onClick={() => onSort({ key: column, direction })}
        aria-label={`${children}: ordenar ${direction === "asc" ? "ascendente" : "descendente"}`}
      >
        {children}
        <Icon size={14} aria-hidden="true" />
      </button>
    </TableHead>
  );
}
