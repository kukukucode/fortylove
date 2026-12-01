import Link from "next/link";

export const ADMIN_PAGE_SIZE = 20;

export function adminPageRange(value: string | undefined) {
  const requested = Number(value);
  const page = Number.isSafeInteger(requested) && requested >= 1 && requested <= 100000 ? requested : 1;
  const start = (page - 1) * ADMIN_PAGE_SIZE;
  return { page, start, end: start + ADMIN_PAGE_SIZE - 1 };
}

export function AdminPagination({
  page,
  total,
  label,
  href,
}: {
  page: number;
  total: number;
  label: string;
  href: (page: number) => string;
}) {
  const last = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
  if (last === 1 && page === 1) return null;
  const previous = page > last ? last : page - 1;

  return (
    <nav className="admin-pagination" aria-label={label}>
      {page > 1 && <Link className="secondary" href={href(previous)}>前へ</Link>}
      <span>{page > last ? `全${last}ページ` : `${page} / ${last}ページ`}</span>
      {page < last && <Link className="secondary" href={href(page + 1)}>次へ</Link>}
    </nav>
  );
}
