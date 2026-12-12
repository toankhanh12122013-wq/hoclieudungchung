"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export type NavItem = { href: string; label: string; icon: string };
export type NavGroup = { label: string; items: NavItem[] };

/** Menu chính: mục công khai + nhóm giáo viên xổ xuống, điện thoại dùng nút ☰. */
export default function HeaderNav({
  publicItems,
  groups,
}: {
  publicItems: NavItem[];
  groups: NavGroup[];
}) {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");

  useEffect(() => {
    setOpen(null);
    setMobile(false);
  }, [pathname]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null);
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  return (
    <>
      <div ref={ref} style={{ display: "contents" }}>
        <nav className="main-nav" aria-label="Menu chính">
          {publicItems.map((it) => (
            <Link key={it.href} href={it.href} className={isActive(it.href) ? "active" : ""}>
              {it.label}
            </Link>
          ))}
          {groups.map((g) => (
            <div key={g.label} className={`nav-group${open === g.label ? " open" : ""}`}>
              <button
                type="button"
                className={g.items.some((i) => isActive(i.href)) ? "active" : ""}
                onClick={() => setOpen(open === g.label ? null : g.label)}
                aria-expanded={open === g.label}
              >
                {g.label} <span className="caret">▾</span>
              </button>
              <div className="nav-menu">
                {g.items.map((it) => (
                  <Link key={it.href} href={it.href} className={isActive(it.href) ? "active" : ""}>
                    <span className="ico">{it.icon}</span> {it.label}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </div>
      <button
        type="button"
        className="hamburger"
        aria-label="Mở menu"
        aria-expanded={mobile}
        onClick={() => setMobile(!mobile)}
      >
        {mobile ? "✕" : "☰"}
      </button>
      {mobile && (
        <nav className="mobile-nav" aria-label="Menu điện thoại">
          {publicItems.map((it) => (
            <Link key={it.href} href={it.href} className={isActive(it.href) ? "active" : ""}>
              <span>{it.icon}</span> {it.label}
            </Link>
          ))}
          {groups.map((g) => (
            <div key={g.label}>
              <div className="grp">{g.label}</div>
              {g.items.map((it) => (
                <Link key={it.href} href={it.href} className={isActive(it.href) ? "active" : ""}>
                  <span>{it.icon}</span> {it.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
      )}
    </>
  );
}
