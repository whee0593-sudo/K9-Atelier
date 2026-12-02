"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Container } from "@/components/luxury/Container";
import { CustomerAuthLink } from "@/components/auth/CustomerAuthLink";

const navItems = [
  { href: "/", label: "The Atelier" },
  { href: "/services", label: "Services" },
  { href: "/gallery", label: "Our Work" },
  { href: "/reviews", label: "Reviews" },
  { href: "/about", label: "About" },
  { href: "/faq", label: "FAQ" },
  { href: "/contact", label: "Contact" },
] as const;

const navLinkBase =
  "inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-sm border-0 px-3 font-body text-[13px] font-medium uppercase tracking-[0.16em] transition duration-500 xl:px-4";

const menuBtnClass =
  "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border-0 px-2 font-body text-[12px] font-medium uppercase tracking-[0.14em] transition duration-500 md:px-4";

/**
 * The wordmark is height-capped; width follows the 1495×764 file.
 * <640: max-h 4.5rem → 141px, also capped by calc(100vw - 15rem).
 * 640–767: max-h 5rem → 157px.
 * 768–1279: max-h 5.5rem → 172px.
 * ≥1280: max-h 7rem → 219px.
 */
const LOGO_SIZES =
  "(max-width: 639px) min(141px, calc(100vw - 15rem)), (max-width: 767px) 157px, (max-width: 1279px) 172px, 219px";

function isNavItemActive(href: string, pathname: string) {
  const path = href.split("#")[0];
  if (!path || path === "/") {
    return false;
  }
  return pathname === path || pathname.startsWith(`${path}/`);
}

function NavLink({
  href,
  label,
  active,
  onNavigate,
}: {
  href: string;
  label: string;
  active?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={
        active
          ? `${navLinkBase} bg-deep-lavender text-ivory`
          : `${navLinkBase} bg-transparent text-taupe hover:bg-dusty-lavender/40 hover:text-ink`
      }
    >
      {label}
    </Link>
  );
}

export function Header({ logo, name }: { logo: string; name: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuPanel = useRef<HTMLDivElement>(null);
  const isBooking = pathname === "/book";
  // Match photo-led directory pages to their content palette.
  const headerClass = pathname === "/" || pathname === "/services"
    ? "sticky top-0 z-50 border-b border-[#E1D8E8] bg-[#FAF7F2] [--color-ivory:#FAF7F2] [--color-ink:#302D33] [--color-taupe:#382440] [--color-deep-lavender:#513562] [--color-dusty-lavender:#EEE7F3]"
    : "sticky top-0 z-50 border-b border-gray-line/70 bg-ivory";

  const closeMenu = () => setOpen(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;

    function closeOnOutsideClick(event: MouseEvent) {
      if (!(event.target instanceof Node)) return;
      if (menuButton.current?.contains(event.target) || menuPanel.current?.contains(event.target)) {
        return;
      }
      setOpen(false);
    }

    document.addEventListener("click", closeOnOutsideClick, true);
    return () => document.removeEventListener("click", closeOnOutsideClick, true);
  }, [open]);

  return (
    <header className={headerClass}>
      <Container className="flex items-center justify-between gap-3 py-2 md:gap-4 md:py-3 xl:gap-6">
        <Link
          href="/"
          className="flex min-w-0 shrink-0 items-center"
          onClick={closeMenu}
        >
          <Image
            src={logo}
            alt={name}
            width={1495}
            height={764}
            sizes={LOGO_SIZES}
            className="h-auto w-auto max-h-[4.5rem] max-w-[calc(100vw-15rem)] sm:max-h-20 sm:max-w-none md:max-h-[5.5rem] xl:max-h-[7rem]"
            priority
          />
        </Link>

        {isBooking ? (
          <p className="hidden font-body text-[12px] font-medium uppercase tracking-[0.14em] text-taupe min-[400px]:inline">
            Booking
          </p>
        ) : (
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary">
            {navItems.map((item) => (
              <NavLink
                key={item.href}
                href={item.href}
                label={item.label}
                active={isNavItemActive(item.href, pathname)}
              />
            ))}
          </nav>
        )}

        {isBooking ? (
          <button
            ref={menuButton}
            type="button"
            className={
              open
                ? `${menuBtnClass} bg-deep-lavender text-ivory`
                : `${menuBtnClass} bg-transparent text-ink hover:bg-dusty-lavender/40`
            }
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Close" : "Menu"}
          </button>
        ) : (
          <div className="flex shrink-0 items-center gap-2 md:gap-3">
            <CustomerAuthLink
              onNavigate={closeMenu}
              className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-sm bg-deep-lavender px-4 text-[12px] font-medium uppercase tracking-[0.12em] text-ivory transition duration-500 hover:bg-ink md:min-h-[50px] md:px-6 md:tracking-[0.16em]"
            />
            <button
              ref={menuButton}
              type="button"
              className={
                open
                  ? `${menuBtnClass} bg-deep-lavender text-ivory lg:hidden`
                  : `${menuBtnClass} bg-transparent text-ink hover:bg-dusty-lavender/40 lg:hidden`
              }
              aria-expanded={open}
              aria-controls="mobile-nav"
              aria-label={open ? "Close menu" : "Open menu"}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? "Close" : "Menu"}
            </button>
          </div>
        )}
      </Container>

      {open && (
        <div
          id="mobile-nav"
          ref={menuPanel}
          onClick={closeMenu}
          className={
            isBooking
              ? "border-t border-gray-line bg-ivory"
              : "border-t border-gray-line bg-ivory lg:hidden"
          }
        >
          <Container className="flex flex-col gap-5 py-6">
            {navItems.map((item) => (
              <NavLink
                key={item.href}
                href={item.href}
                label={item.label}
                active={isNavItemActive(item.href, pathname)}
                onNavigate={closeMenu}
              />
            ))}
            {isBooking ? (
              <NavLink
                href="/contact"
                label="Need Help?"
                active={isNavItemActive("/contact", pathname)}
                onNavigate={closeMenu}
              />
            ) : null}
          </Container>
        </div>
      )}
    </header>
  );
}
