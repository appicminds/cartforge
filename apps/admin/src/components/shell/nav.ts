import {
  Palette,
  MapPin,
  Boxes,
  Building2,
  Clock,
  Contact,
  CreditCard,
  FolderTree,
  Earth,
  FileText,
  Globe,
  Home,
  LayoutGrid,
  Layers,
  SquarePlus,
  Tags,
  Menu,
  Newspaper,
  Paintbrush,
  Package,
  Percent,
  Receipt,
  Settings,
  SlidersHorizontal,
  Tag,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { PERMISSIONS, type Permission } from "@cartforge/types";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Hidden unless the user has this permission in the active store. */
  permission?: Permission;
  /** Only for platform administrators (works without an open store). */
  platformOnly?: boolean;
  /** Sub-pages, shown under the item while you're in that part of the admin. */
  children?: NavItem[];
  /** Sub-pages have their own menu (Settings); the sidebar doesn't list them. */
  childrenHidden?: boolean;
}

export interface NavSection {
  label?: string;
  items: NavItem[];
}

/**
 * Admin navigation (Appendix A). Only routes that exist are listed — modules are
 * added here as they ship, never as dead links. Everyday work first, then sales
 * channels, then settings.
 */
export const NAV: NavSection[] = [
  {
    items: [
      { label: "Home", href: "/admin", icon: Home },
      {
        label: "Orders",
        href: "/admin/orders",
        icon: Receipt,
        permission: PERMISSIONS.ORDERS_READ,
      },
      {
        label: "Products",
        href: "/admin/products",
        icon: Package,
        permission: PERMISSIONS.PRODUCTS_READ,
        children: [
          {
            label: "Collections",
            href: "/admin/collections",
            icon: Layers,
            permission: PERMISSIONS.PRODUCTS_READ,
          },
          {
            label: "Add-ons",
            href: "/admin/addons",
            icon: SquarePlus,
            permission: PERMISSIONS.PRODUCTS_READ,
          },
          {
            label: "Labels",
            href: "/admin/labels",
            icon: Tags,
            permission: PERMISSIONS.PRODUCTS_READ,
          },
          {
            label: "Categories",
            href: "/admin/categories",
            icon: FolderTree,
            permission: PERMISSIONS.PRODUCTS_READ,
          },
          {
            label: "Inventory",
            href: "/admin/inventory",
            icon: Boxes,
            permission: PERMISSIONS.INVENTORY_READ,
          },
        ],
      },
      {
        label: "Customers",
        href: "/admin/customers",
        icon: Contact,
        permission: PERMISSIONS.CUSTOMERS_READ,
      },
      {
        label: "Discounts",
        href: "/admin/discounts",
        icon: Tag,
        permission: PERMISSIONS.STORE_READ,
        children: [
          {
            label: "Sales",
            href: "/admin/discounts/sales",
            icon: Percent,
            permission: PERMISSIONS.STORE_READ,
          },
        ],
      },
      {
        label: "Markets",
        href: "/admin/settings/markets",
        icon: Earth,
        permission: PERMISSIONS.STORE_READ,
      },
    ],
  },
  {
    label: "Sales channels",
    items: [
      {
        label: "Online store",
        href: "/admin/online-store",
        icon: Paintbrush,
        permission: PERMISSIONS.STORE_READ,
        children: [
          {
            label: "Themes",
            href: "/admin/online-store",
            icon: Paintbrush,
            permission: PERMISSIONS.STORE_READ,
          },
          {
            label: "Pages",
            href: "/admin/online-store/pages",
            icon: FileText,
            permission: PERMISSIONS.STORE_READ,
          },
          {
            label: "Blog posts",
            href: "/admin/online-store/blog",
            icon: Newspaper,
            permission: PERMISSIONS.STORE_READ,
          },
          {
            label: "Navigation",
            href: "/admin/online-store/navigation",
            icon: Menu,
            permission: PERMISSIONS.STORE_READ,
          },
        ],
      },
    ],
  },
  {
    label: "Apps",
    items: [
      {
        label: "Apps",
        href: "/admin/apps",
        icon: LayoutGrid,
        permission: PERMISSIONS.STORE_READ,
        // Sub-items are the store's installed apps, added by the sidebar (useInstalledAppsNav).
      },
    ],
  },
  {
    label: "Platform",
    items: [
      { label: "All stores", href: "/admin/platform/stores", icon: Building2, platformOnly: true },
    ],
  },
];

/** Settings → its own menu (Settings layout), Shopify-style. Only settings we really have. */
export const SETTINGS_NAV: NavItem[] = [
  {
    label: "General",
    href: "/admin/settings/general",
    icon: SlidersHorizontal,
    permission: PERMISSIONS.STORE_READ,
  },
  {
    label: "Checkout",
    href: "/admin/settings/checkout",
    icon: CreditCard,
    permission: PERMISSIONS.STORE_READ,
  },
  {
    label: "Payments",
    href: "/admin/settings/payments",
    icon: Wallet,
    permission: PERMISSIONS.STORE_READ,
  },
  {
    label: "Markets",
    href: "/admin/settings/markets",
    icon: Earth,
    permission: PERMISSIONS.STORE_READ,
  },
  {
    label: "Locations",
    href: "/admin/settings/locations",
    icon: MapPin,
    permission: PERMISSIONS.INVENTORY_READ,
  },
  {
    label: "Colors",
    href: "/admin/settings/colors",
    icon: Palette,
    permission: PERMISSIONS.PRODUCTS_READ,
  },
  {
    label: "Coming soon",
    href: "/admin/settings/coming-soon",
    icon: Clock,
    permission: PERMISSIONS.STORE_READ,
  },
  {
    label: "Domains",
    href: "/admin/settings/domains",
    icon: Globe,
    permission: PERMISSIONS.STORE_READ,
  },
  {
    label: "Team",
    href: "/admin/settings/team",
    icon: Users,
    permission: PERMISSIONS.STAFF_READ,
  },
];

NAV.push({
  items: [
    {
      label: "Settings",
      href: "/admin/settings",
      icon: Settings,
      permission: PERMISSIONS.STORE_READ,
      children: SETTINGS_NAV,
      childrenHidden: true,
    },
  ],
});

/** Where the installed apps hang in the menu. */
export const APPS_HREF = "/admin/apps";

/** The item whose hidden sub-pages include this one (Settings → General). */
export function parentOf(item: NavItem): NavItem | undefined {
  return NAV.flatMap((s) => s.items).find((i) => i.childrenHidden && i.children?.includes(item));
}

/** Every item, sub-pages first so they win over a parent with the same address. */
function allItems(): NavItem[] {
  return NAV.flatMap((s) => s.items.flatMap((i) => [...(i.children ?? []), i]));
}

/** The menu entry for a page: an exact match, else the longest address the page sits under. */
export function findNavItem(pathname: string): NavItem | undefined {
  const all = allItems();
  return (
    all.find((i) => i.href === pathname) ??
    all
      .filter((i) => i.href !== "/admin" && pathname.startsWith(`${i.href}/`))
      .sort((a, b) => b.href.length - a.href.length)[0]
  );
}
