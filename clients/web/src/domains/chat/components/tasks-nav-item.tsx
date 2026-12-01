import { ListChecks } from "lucide-react";
import { useLocation, useNavigate } from "react-router";

import { PanelItem, SIDE_MENU_TILE_SIZE } from "@mycadet/design-library";

import { SidebarIconTile } from "@/components/sidebar-icon-tile";
import { SIDEBAR_PILL_GAP_CLASSES } from "@/components/sidebar-nav-geometry";
import { useTranslation } from "@/i18n";
import { isTasksPath, routes } from "@/utils/routes";

export interface TasksNavItemProps {
  collapsed: boolean;
  /** Called after navigating, e.g. to close the overlay drawer. */
  onNavigate?: () => void;
}

/**
 * Shortcut to the Tasks view (the guardian's task list), drawn at the top of
 * the conversation list, right above Pinned. A pill when the menu is
 * expanded, the rail's icon tile when collapsed; highlighted while a Tasks
 * page is open.
 */
export function TasksNavItem({ collapsed, onNavigate }: TasksNavItemProps) {
  const { t } = useTranslation("chat");
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const label = t("tasksNavItem.label");
  const open = () => {
    void navigate(routes.tasks.root);
    onNavigate?.();
  };
  if (collapsed) {
    return (
      <SidebarIconTile
        icon={ListChecks}
        label={label}
        tooltipSide="right"
        size={SIDE_MENU_TILE_SIZE}
        onSelect={open}
      />
    );
  }
  return (
    <PanelItem
      shape="pill"
      icon={ListChecks}
      label={label}
      active={isTasksPath(pathname)}
      onSelect={open}
      className={SIDEBAR_PILL_GAP_CLASSES}
    />
  );
}
