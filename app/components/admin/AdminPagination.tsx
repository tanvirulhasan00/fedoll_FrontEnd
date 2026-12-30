import React from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/24/outline";

interface AdminPaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  pageSizeOptions?: number[];
}

export const AdminPagination: React.FC<AdminPaginationProps> = ({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [20, 50, 100],
}) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  if (totalItems === 0) return null;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-stone-200/80 dark:border-neutral-800 text-xs">
      <div className="flex items-center gap-3 text-gray-500 dark:text-neutral-400">
        <span>
          Showing <strong className="text-gray-900 dark:text-white">{start}</strong>–
          <strong className="text-gray-900 dark:text-white">{end}</strong> of{" "}
          <strong className="text-gray-900 dark:text-white">{totalItems}</strong>
        </span>

        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5">
            <span className="text-[11px]">Rows:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange(Number(e.target.value));
                onPageChange(1);
              }}
              className="px-2 py-1 rounded-lg bg-stone-50 dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700 text-gray-800 dark:text-neutral-200 font-semibold text-xs"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-neutral-700 text-gray-700 dark:text-neutral-200 font-semibold hover:bg-stone-50 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
        >
          <ChevronLeftIcon className="size-3.5" />
          <span>Prev</span>
        </button>

        <span className="px-3 py-1.5 rounded-xl bg-stone-100 dark:bg-neutral-800 font-mono font-bold text-gray-800 dark:text-neutral-200">
          {safePage} / {totalPages}
        </span>

        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-neutral-700 text-gray-700 dark:text-neutral-200 font-semibold hover:bg-stone-50 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
        >
          <span>Next</span>
          <ChevronRightIcon className="size-3.5" />
        </button>
      </div>
    </div>
  );
};

export default AdminPagination;
