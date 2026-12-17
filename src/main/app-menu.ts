/**
 * Application menu. On macOS a menu is required for standard editing shortcuts (Cmd+C, Cmd+V...)
 * to reach web pages. Browser shortcuts are not registered here: they are matched in the main
 * process from before-input-event so the user can rebind them (see shortcuts in ./controller).
 * On Windows and Linux the frameless window has no menu bar; the "⋯" button opens this menu.
 */
import { app, Menu, type MenuItemConstructorOptions } from 'electron';
import type { CommandId } from '@shared/commands';

export function buildAppMenu(run: (id: CommandId) => void): Menu {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { label: 'Settings…', click: () => run('settings.open') },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Tab', click: () => run('tab.new') },
        { label: 'Reopen Closed Tab', click: () => run('tab.reopen') },
        { label: 'Close Tab', click: () => run('tab.close') },
        { type: 'separator' },
        { label: 'Save Page As…', click: () => run('page.save') },
        { label: 'Print…', click: () => run('page.print') },
        ...(isMac ? [] : [{ type: 'separator' as const }, { label: 'Settings', click: () => run('settings.open') }, { role: 'quit' as const }]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Find in Page…', click: () => run('find.open') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Command Palette', click: () => run('palette.open') },
        { label: 'Toggle Sidebar', click: () => run('sidebar.toggle') },
        { label: 'Toggle Bookmarks Bar', click: () => run('bookmarksBar.toggle') },
        { label: 'Split View', click: () => run('split.toggle') },
        { type: 'separator' },
        { label: 'Standard Mode', click: () => run('mode.standard') },
        { label: 'Compact Mode', click: () => run('mode.compact') },
        { label: 'Immersive Mode', click: () => run('mode.immersive') },
        { label: 'Pure Mode', click: () => run('mode.pure') },
        { label: 'Custom Mode', click: () => run('mode.custom') },
        { label: 'Toggle Full Screen', click: () => run('fullscreen.window') },
        { type: 'separator' },
        { label: 'Zoom In', click: () => run('zoom.in') },
        { label: 'Zoom Out', click: () => run('zoom.out') },
        { label: 'Actual Size', click: () => run('zoom.reset') },
        { type: 'separator' },
        { label: 'Aether Studio', click: () => run('studio.open') },
        { label: 'AI Chat', click: () => run('ai.open') },
      ],
    },
    {
      label: 'Go',
      submenu: [
        { label: 'Back', click: () => run('nav.back') },
        { label: 'Forward', click: () => run('nav.forward') },
        { label: 'Reload', click: () => run('nav.reload') },
        { label: 'Home', click: () => run('nav.home') },
        { type: 'separator' },
        { label: 'History', click: () => run('history.open') },
        { label: 'Bookmarks', click: () => run('bookmarks.open') },
        { label: 'Downloads', click: () => run('downloads.open') },
      ],
    },
    {
      label: 'Tools',
      submenu: [
        { label: 'AI Assistant', click: () => run('ai.toggle') },
        { label: 'Dev Studio', click: () => run('devmode.toggle') },
        { label: 'Media Center', click: () => run('media.panel') },
        { label: 'Developer Tools', click: () => run('devtools.toggle') },
        { label: 'Take Screenshot', click: () => run('page.screenshot') },
      ],
    },
    { role: 'windowMenu' },
  ];
  return Menu.buildFromTemplate(template);
}
