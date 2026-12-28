import { AnswerPanel } from "@workspace/ui/components/page-grid";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  standalone = false,
}: {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  standalone?: boolean;
}) {
  const Heading = standalone ? "h1" : "h2";
  return (
    <div
      className={
        standalone
          ? "mx-auto max-w-[680px] min-[701px]:pt-[clamp(24px,10vh,100px)]"
          : "mt-5"
      }
    >
      <AnswerPanel>
        {!!Icon && (
          <div className="text-muted-foreground mb-4 flex items-center gap-3.5 min-[701px]:mb-5">
            <Icon aria-hidden className="text-primary size-5" />
            WuWaKit
          </div>
        )}
        <Heading className="mb-3.5">{title}</Heading>
        {!!children && (
          <div className="text-muted-foreground max-w-[40ch]">{children}</div>
        )}
        {!!action && <div className="mt-6">{action}</div>}
      </AnswerPanel>
    </div>
  );
}
