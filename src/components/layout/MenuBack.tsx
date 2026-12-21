import type { MouseEvent, ReactNode } from "react";
import { Link, useNavigate, type To } from "react-router-dom";
import { NavIcon } from "@/components/ui/Icon";

interface BackLinkProps {
  to: To;
  className?: string;
  children: ReactNode;
}

export function BackLink({ to, className = "menu-back", children }: BackLinkProps) {
  const navigate = useNavigate();

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) return;

    const historyIndex = window.history.state?.idx;
    if (typeof historyIndex === "number" && historyIndex > 0) {
      event.preventDefault();
      navigate(-1);
    }
  };

  return (
    <Link to={to} className={className} onClick={handleClick}>
      {children}
    </Link>
  );
}

export function MenuBack({ to, label }: { to: string; label: string }) {
  return (
    <div className="menu-toolbar">
      <BackLink to={to}>
        <NavIcon name="back" />
        {label}
      </BackLink>
    </div>
  );
}
