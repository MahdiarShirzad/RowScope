import type { ComponentProps } from "react";

import { cn } from "../lib/utils";

function Label({ className, ...props }: ComponentProps<"label">) {
  return (
    <label
      data-slot="label"
      className={cn(
        "text-foreground flex items-center gap-1.5 text-xs leading-none font-medium select-none",
        className,
      )}
      {...props}
    />
  );
}

export { Label };
