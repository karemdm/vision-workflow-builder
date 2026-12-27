import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { Link, type LinkProps } from "react-router";
import type { LucideIcon } from "lucide-react";

/** Visual weight of a button. Use one "primary" per region. */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

/** Props shared by {@link Button} and {@link ButtonLink}. */
interface ButtonLookProps {
  variant?: ButtonVariant;
  icon?: LucideIcon;
  children: ReactNode;
}

/** Props of {@link Button}. */
export type ButtonProps = ButtonLookProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
    /** Ref of the button element, for a dialog that focuses it on open. */
    ref?: Ref<HTMLButtonElement>;
  };

/** Props of {@link ButtonLink}. */
export type ButtonLinkProps = ButtonLookProps & Omit<LinkProps, "children">;

/**
 * Builds the class list of a button look.
 * @param variant - The visual weight.
 * @param extra - Extra classes from the caller.
 * @returns The class string.
 */
export function buttonClassName(variant: ButtonVariant, extra?: string): string {
  return ["btn", `btn--${variant}`, extra].filter(Boolean).join(" ");
}

/**
 * Renders the inside of a button: an optional icon then the label.
 * @param props - Icon and label.
 * @returns The content.
 */
function ButtonContent({ icon: Icon, children }: Pick<ButtonLookProps, "icon" | "children">): ReactNode {
  return (
    <>
      {Icon !== undefined && <Icon aria-hidden="true" className="btn__icon" />}
      <span>{children}</span>
    </>
  );
}

/**
 * A button with a text label (44 px touch target). Defaults to type="button".
 * @param props - Variant, optional icon, label and native button attributes.
 * @returns The button element.
 */
export function Button({ variant = "secondary", icon, children, className, type = "button", ...rest }: ButtonProps): ReactNode {
  return (
    <button type={type} className={buttonClassName(variant, className)} {...rest}>
      <ButtonContent icon={icon}>{children}</ButtonContent>
    </button>
  );
}

/**
 * A router link that looks like a button, for actions that navigate.
 * @param props - Variant, optional icon, label and link attributes.
 * @returns The link element.
 */
export function ButtonLink({ variant = "secondary", icon, children, className, ...rest }: ButtonLinkProps): ReactNode {
  return (
    <Link className={buttonClassName(variant, className)} {...rest}>
      <ButtonContent icon={icon}>{children}</ButtonContent>
    </Link>
  );
}
