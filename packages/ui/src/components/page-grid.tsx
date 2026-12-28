import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

export function PageGrid({
  answer,
  children,
  className,
}: {
  answer: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 items-start gap-8 min-[701px]:gap-10 min-[1101px]:grid-cols-[minmax(416px,39%)_minmax(0,1fr)] min-[1101px]:gap-[clamp(40px,5vw,76px)]",
        className
      )}
    >
      {answer}
      <div className="min-w-0 min-[1101px]:pt-3">{children}</div>
    </div>
  );
}

export function AnswerPanel({
  amber,
  className,
  ...props
}: ComponentProps<"section"> & { amber?: boolean }) {
  return (
    <section
      className={cn(
        "rounded-answer top-5 -mx-3 flex min-w-0 flex-col px-3 pt-[22px] pb-6 min-[701px]:mx-0 min-[701px]:p-8 min-[1101px]:p-9 [&>h1]:mb-3.5 [&>p]:max-w-[40ch] [@media(min-width:1101px)_and_(min-height:820px)]:sticky",
        amber
          ? "bg-primary text-primary-foreground [&_.text-muted-foreground]:text-primary-soft [&_:focus-visible]:outline-primary-foreground"
          : "bg-card",
        className
      )}
      {...props}
    />
  );
}

export function DetailRow({
  className,
  title,
  value,
  children,
  ...props
}: Omit<ComponentProps<"details">, "title"> & {
  title: ReactNode;
  value?: ReactNode;
}) {
  return (
    <details
      className={cn("group/row border-b first:border-t", className)}
      {...props}
    >
      <summary className="hover:text-primary group-open/row:text-primary flex min-h-16 list-none items-center gap-4 py-2 font-[550]">
        {title}
        <span className="text-muted-foreground ml-auto text-right font-normal max-[701px]:max-w-[54%] max-[701px]:text-sm">
          {value}
        </span>
        <ChevronDown
          aria-hidden
          className="text-input size-5 shrink-0 group-open/row:rotate-180"
        />
      </summary>
      <div className="text-muted-foreground pb-5">{children}</div>
    </details>
  );
}
