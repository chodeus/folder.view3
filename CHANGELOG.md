# Changelog

After updating, hard-refresh your browser (Ctrl/Cmd+Shift+R) and clear its cache if the page doesn't display correctly — before submitting a debug .json.

## Unreleased

- Fixed: A renamed container keeps its place in a custom autostart order
- Fixed: On the Autostart tab, a container you switch on again goes back to its place in the custom order
- Improved: By touch, hold a row to drag it, and the page scrolls along at its edge. A swipe now scrolls the page instead of moving a container
- Fixed: Long container and folder names show in full on the settings page
- Fixed: On a phone, the Autostart tab shows each container's position number
- Fixed: In the folder editor, a container can be dragged to the last place
- Fixed: On the settings page, tabs no longer overlap and button texts stay inside their buttons
- Fixed: On the Autostart tab, an Apply in Folder-based or Off mode keeps your custom start order: it is back when you choose Custom sequence again

## 2026.12.31.3 (beta)

- Fixed: On the Autostart tab, an Apply in Folder-based or Off mode keeps your custom start order: it is back when you choose Custom sequence again

## 2026.12.31.2 (beta)

- Improved: By touch, hold a row to drag it, and the page scrolls along at its edge. A swipe now scrolls the page instead of moving a container
- Fixed: Long container and folder names show in full on the settings page
- Fixed: On a phone, the Autostart tab shows each container's position number
- Fixed: In the folder editor, a container can be dragged to the last place
- Fixed: On the settings page, tabs no longer overlap and button texts stay inside their buttons

## 2026.12.31.1 (beta)

- Fixed: A renamed container keeps its place in a custom autostart order
- Fixed: On the Autostart tab, a container you switch on again goes back to its place in the custom order

## 2026.12.26

- New: Pick the color of folder and container names highlighted for an update, per folder, as a default and for the Dashboard
- New: Folder menus, the folder editor and the settings page work with the keyboard, with better screen reader support
- Improved: Removing a container or a VM in Unraid also takes it out of its folder
- Fixed: Renamed containers stay in their folder in more cases, including Compose containers
- Fixed: Containers that are missing for a while keep their place in their folder
- Fixed: Text and dialogs are easier to read on the White and Azure themes
- Fixed: Several ways that saving could overwrite your settings or the wrong custom action
- Fixed: A container whose icon address no longer works shows the icon Unraid saved instead of a question mark
- Fixed: Small fixes to the preview popup's Autostart switch, Dashboard warnings on Unraid 7.0 and 7.1, and Enter in the folder editor

## 2026.12.26.3 (beta)

- Fixed: A container whose icon address no longer works shows the icon Unraid saved instead of a question mark

## 2026.12.26.2 (beta)

- Improved: Removing a container or a VM in Unraid also takes it out of its folder
- Fixed: Apply in the folder editor works again after changing only a switch, a color or the order of containers

## 2026.12.26.1 (beta)

- New: Pick the color of folder and container names highlighted for an update, per folder, as a default and for the Dashboard
- New: Folder menus on Docker, VMs and the Dashboard open and work with the keyboard
- Improved: The folder editor and settings page work with the keyboard and screen readers, including the order of containers in a folder
- Improved: On the settings page, each color has its own row under its switch
- Fixed: A renamed container stays in its folder in more cases, including Compose containers and ones that share an image
- Fixed: A container that is missing for a while keeps its place in its folder, and saving the folder no longer removes it
- Fixed: Text and dialogs that were hard to read on the White and Azure themes
- Fixed: Editing a custom action after deleting another one no longer changes the wrong one
- Fixed: The Defaults, Autostart and CSS tabs no longer save over settings they could not read
- Fixed: Import on the CSS tab refuses a file that is not a CSS config
- Fixed: The preview popup's Autostart switch matches the container's. Where it did nothing, such as on the Dashboard, it is now text
- Fixed: On Unraid 7.0 and 7.1, Dashboard warnings no longer sit behind the header
- Fixed: Enter in the folder editor saves the folder instead of resetting a color

## 2026.12.24

- Improved: Long folder names on Docker and VMs are now shortened with "…". Hover to see the full name
- Improved: The debug file records more of your display settings and hides more of your server's addresses
- Fixed: A click in a folder's menu runs only that item's action
- Fixed: Dragged folders land where you drop them
- Fixed: The page no longer loads forever when Unraid's Docker or VM list request fails
- Fixed: Many layout problems in the Docker and VM lists, including column widths, headers, long names, browser zoom and fixed listing heights
- Fixed: On Unraid 7.0 and 7.1, exports and the debug file now save, and misplaced banners and buttons are back in place
- Fixed: CSS Tool settings that didn't work or were mislabeled are fixed or removed
- Fixed: Small fixes to the container preview popup and the Export Everything file name

## 2026.12.24.2 (beta)

- fix: a click in a folder's menu runs only that item's action

## 2026.12.24.1 (beta)

- Fixed: A long container or VM name breaks onto more lines instead of making the list scroll sideways
- Fixed: At browser zoom or display scaling, Docker's Application column is wide enough for long names again

## 2026.12.23.3 (beta)

- Fixed: A click in the blank space below the page closes a container's preview popup
- Fixed: With the browser's developer tools open, the server's log no longer gets an error about a missing chart.umd.min.js.map

## 2026.12.23.2 (beta)

- Improved: A long folder name on Docker and VMs is cut short with "…" and shows in full on hover, so its open button stays in view
- Improved: Long VM names get as much room as Unraid gives them
- Fixed: Docker's column headers no longer run together when the list scrolls sideways
- Fixed: Docker's columns no longer move when the first CPU and memory stats arrive
- Fixed: The CSS Tool's "Chevron color" now colors the folder's arrow
- Fixed: The CSS Tool's "App name max width" did nothing on Docker and VMs. It is now "Folder name max width" under Dashboard, where it works
- Removed: The CSS Tool's "Row separator bg", which did nothing; "Separator color" sets the line

## 2026.12.23.1 (beta)

- Improved: The debug file hides your server's address in links, and its local and Tailscale IPs
- Fixed: Docker's list no longer scrolls sideways further than its text needs
- Fixed: The Docker and VM columns keep their proportions at browser zoom and display scaling
- Fixed: Long VM descriptions wrap on a phone instead of widening the list
- Fixed: With a fixed listing height, the page no longer scrolls further than Unraid's own
- Fixed: On Unraid 7.1, the Basic View switch is back in place and error banners no longer cover the headers
- Fixed: On Unraid 7.0, the incognito button no longer covers the title bar in Gray and Azure
- Fixed: Export Everything names its file with your local date

## 2026.12.22.3 (beta)

- Improved: The debug file now records the settings that change how your lists are drawn
- Fixed: With a fixed listing height, Docker's rows and folder previews line up with their headers
- Fixed: With a fixed listing height, a long VM list lines up with its headers and keeps its scroll position
- Fixed: Docker's columns fit again when the page's scrollbar shows or a started container needs more room
- Fixed: On Unraid 7.0 and 7.1, a fixed-height Docker list follows the window's height
- Fixed: A dragged folder lands where it is dropped, first and last place included
- Fixed: Dragging a folder on the VMs page no longer hides the VM or folder after it
- Fixed: The page no longer loads forever when Unraid's Docker or VM list request fails
- Fixed: On Unraid 7.0 and 7.1, the debug file and the settings page's folder exports now save

## 2026.12.22

- New: A folder regex can match a container's image, network or Compose project instead of its name
- New: Folder regexes have an Ignore case option, VM folders included
- New: The folder autostart switch shows MIX when only some of its members autostart (by adman234)
- Improved: Folders on the Docker tab show sooner when the page loads
- Improved: The Docker and VMs pages keep their scroll position when their list reloads
- Improved: A folder's custom action that Unraid refuses now shows the reason
- Improved: A container stop that takes over 60 seconds now says it may still finish
- Improved: A folder regex that doesn't compile now shows its error, and the editor won't save it
- Improved: Long names on the Dashboard end in "…" and show in full when you hover over them
- Improved: The VMs page's Name column now makes room for long names inside closed folders
- Fixed: Stopping a VM folder no longer cuts a VM's power when shutting down takes over 10 seconds
- Fixed: Restarting a VM folder also works for VMs that take over 10 seconds to shut down
- Fixed: A VM folder's custom Resume and Restart actions now work, and Resume also wakes hibernated VMs
- Fixed: A VM folder's autostart switch now sets every VM in the folder, not just the first
- Fixed: The VMs page's columns no longer move when a folder or a VM's details open or shut
- Fixed: With a fixed listing height, the VMs page's rows stay lined up under their headers
- Fixed: A VM's details keep Unraid's colours, the list its stripes, and an open folder its bottom line
- Fixed: Stopping a Docker folder gives its containers the time set in Docker Stop Timeout
- Fixed: Restarting a Docker folder uses a container's own stop timeout, if it has one
- Fixed: Containers on br0 stay reachable over WireGuard after their folder starts or restarts them
- Fixed: A container running an older image than its tag no longer shows as up to date
- Fixed: Unraid's saved Docker order now agrees with the page for regexes with an escaped slash or accents
- Fixed: Docker's columns no longer overlap, or move when folders open or shut, stats arrive or the list reloads
- Fixed: Docker folder previews no longer flash or draw wrong row lines when a folder opens or closes
- Fixed: A Docker folder opened after the window was resized now fits the window
- Fixed: The CSS Tool's row colours now work on the Docker page (alternate rows need Unraid 7.1+)
- Fixed: The Docker, VMs and Dashboard lists no longer flash without their folders when they reload
- Fixed: FolderView3 no longer keeps old folder lists in memory each time the Docker or VMs list reloads
- Fixed: Under an FV3 toggle style, each autostart switch keeps its label beside it
- Fixed: One Add Folder button shows, also when an older folder plugin has added its own

## 2026.12.22.2 (beta)

- Docker folder previews no longer flash when a folder opens or closes
- The lines between a preview's rows now show and go correctly when a folder opens or closes
- With a CSS Tool preset, a folder's row no longer stays tall for a moment when its preview shrinks

## 2026.12.22.1 (beta)

- Stopping a VM folder no longer cuts a VM's power when shutting down takes over 10 seconds
- Restarting a VM folder also works for VMs that take over 10 seconds to shut down
- A VM folder's custom Resume and Restart actions now resume and restart its VMs
- A custom Resume action also wakes hibernated VMs
- Stopping a Docker folder gives its containers the time set in Docker Stop Timeout
- Restarting a Docker folder uses a container's own stop timeout, if it has one
- Containers on br0 stay reachable over WireGuard after their folder starts or restarts them
- A folder's custom action that Unraid refuses now shows the reason
- A container stop that takes over 60 seconds now says it may still finish
- Folders on the Docker tab show sooner when the page loads
- A mixed folder's autostart switch now uses the same colours as an On switch

## 2026.12.19.1 (beta)

- Long names on the Dashboard end in "…" and show in full when you hover over them
- Docker's columns no longer move when a folder opens or shuts, stats arrive or the list reloads
- The VMs page's columns no longer move when a folder or a VM's details open or shut
- The VMs page's Name column fits the longest name, so a folder's arrow sits beside its names
- With a fixed listing height, the VMs page's rows stay lined up under their headers
- The Docker, VMs and Dashboard lists no longer flash without their folders when they reload
- A container running an older image than its tag no longer shows as up to date

## 2026.12.17.2 (beta)

- The Docker and VMs pages no longer jump when their list reloads
- The folder editor's regex error sits on its own line under the Regex field
- Docker's column titles and values no longer run into the next column
- A Docker folder opened after the window was resized now fits the window
- Opening or shutting a Docker folder moves the page once, not twice
- An opened VM's details no longer show an empty striped row under them
- A VM's details keep Unraid's own colours, and the list keeps its stripes
- Under an FV3 toggle style, each autostart switch keeps its label beside it
- Under an FV3 toggle style, a mixed folder's switch uses that style's own track
- Docker's Autostart column fits the longest On, Off or Mix label

## 2026.12.17.1 (beta)

- A folder regex can match a container's image, network or Compose project instead of its name
- Folder regexes have an Ignore case option, VM folders included
- The folder autostart switch shows MIX when only some of its members autostart (by adman234)
- The Docker and VMs pages keep their scroll position when the list redraws
- The CSS Tool's row colours now work on the Docker page (alternate rows need Unraid 7.1+)
- A VM folder's autostart switch now sets every VM in the folder, not just the first
- A folder regex that doesn't compile now shows its error, and the editor won't save it
- FolderView3 no longer keeps old folder lists in memory each time the Docker or VMs list reloads
- Unraid's saved Docker order now agrees with the page for regexes with an escaped slash or accents
- An open VM folder's bottom line now shows under its last VM
- One Add Folder button shows, also when an older folder plugin has added its own

## 2026.11.17

- Folder actions that Unraid refuses now show its reason instead of raw JSON
- A failed update no longer deletes the package the installed version reinstalls from at boot
- The error log no longer lists Unraid's own PHP warnings as FolderView3 errors
- Unraid's saved Docker order keeps folder members together in every start order mode, Off included
- A container two folders' regexes match is saved with the folder the Docker page shows it in
- Autostart mode Off now says FolderView3 never reorders the autostart file

## 2026.11.16.2 (beta)

- Unraid's saved Docker order keeps each folder's containers with it, so new members no longer come first
- A container two folders' regexes match is saved with the folder the Docker page shows it in
- Autostart mode Off now says FolderView3 never reorders the autostart file

## 2026.11.16.1 (beta)

- The error log no longer lists Unraid's own PHP warnings as FolderView3 errors

## 2026.11.14.3 (beta)

- A failed update no longer deletes the package the installed version reinstalls from at boot

## 2026.11.14.2 (beta)

- Folder actions that Unraid refuses now show its reason instead of raw JSON

## 2026.11.14

- Folders no longer vanish when the Docker, VMs or Dashboard lists reload
- VMs page folders keep their saved place, and folders show in empty lists
- Dashboard tiles load independently, and full-width panels stay in place
- Folder saves from two tabs, or made at once, no longer overwrite each other
- Failed or partly applied saves now say so instead of reporting success
- Autostart order now matches the Docker page, also with a damaged userprefs.cfg
- Imports keep the file's folder order; settings lists folders in page order
- FolderView Plus migration fixes: hidden members, branch exports, script arguments, icons
- Docker page shows an update when a container's tag moves to another image
- Advanced preview menu keeps its spacing on Unraid 7.4
- Display fixes: incognito Tailscale tooltip, theme import log

## 2026.11.14.1 (beta)

- Folder saves from two tabs, or made at once, no longer overwrite each other
- Apply Defaults accepts only valid values for each setting
- Imports keep the file's folder order and place new folders above existing ones
- Settings page lists folders in the same order as the Docker and VMs pages
- FolderView Plus branch exports (a folder with its subfolders) now import
- FolderView Plus User Script actions with & # % ? in their arguments now import
- FolderView Plus icons show the default icon once FolderView Plus is removed

## 2026.11.13.3 (beta)

- VMs page folders stay in their saved place, also when two folders sit next to each other, and keep their VMs inside
- Saved folders now show when the Docker or VMs list has nothing else in it

## 2026.11.13.2 (beta)

- Dashboard folders no longer vanish when the Docker and VMs tiles reload at the same time
- A slow or failed folder request now holds up only its own Dashboard tile
- In the full-width Dashboard layout, opened folders get their panel in the right place after every reload
- A folder hidden by "hide stopped" no longer leaves an empty full-width panel, and gets its panel back when shown

## 2026.11.13.1 (beta)

- Folders no longer vanish when the Docker or VMs list reloads twice quickly
- Debug download now records how each Docker and VMs list was drawn

## 2026.11.12.1 (beta)

- FolderView Plus imports now keep hidden regex and label members
- Incognito mode now hides Unraid's Tailscale tooltip on the Docker page
- Docker page shows an update when a container's tag moves to another image
- Advanced preview menu keeps its spacing on Unraid 7.4
- Theme import log now stays on its newest line
- Autostart order of new folders now matches the Docker page
- A damaged or leftover userprefs.cfg no longer moves folders or reorders autostart
- Folder saves and Reset Order now warn if the start order was not updated
- Saves from a stale or signed-out tab now say to reload the page
- A save that cannot be written to flash no longer reports success

## 2026.10.29.2

- Advanced preview CSS fixes when browser is zoomed

## 2026.10.29.1 (beta)

- Advanced preview CSS fixes when browser is zoomed

## 2026.10.29

- Resolved the width reset also drops the last-measured fallback snapshot
- Improved the spacing and layout of the variables tab (thankyou Hernandito)
- Docker version labels are no longer cut off after Check for Updates
- Folder editor hides containers held by another folder's specific regex (thankyou Joly0)
- Tick "Show other folders' regex matches" in Containers / VMs to see them
- Folder editor flags containers another folder's regex also matches
- Migrated from Chart.js 3 to Chart.js 4 (CVE-2026-17495)
- Advanced preview arrow and popup now centre on the container icon
- Advanced preview border now matches the arrow on every side (thankyou Masterwish)
- Advanced preview graph no longer shows a scrollbar
- Advanced preview CPU bar no longer has a block drawn over it
- Advanced preview CPU and memory now update on the Dashboard
- CPU figures now count every thread, so hybrid Intel CPUs read correctly
- No container goes missing from CPU stats or folder totals
- Dashboard advanced preview has live stats without the Unraid API
- Stats keep updating if the Unraid API stops sending them

## 2026.10.28.2 (beta)

- Advanced preview CPU bar no longer has a block drawn over it
- Advanced preview CPU and memory now update on the Dashboard
- Advanced preview shows CPU and memory to two decimals
- CPU figures now count every thread, so hybrid Intel CPUs read correctly
- No container goes missing from CPU stats or folder totals
- Dashboard advanced preview has live stats without the Unraid API
- Stats keep updating if the Unraid API stops sending them

## 2026.10.28.1 (beta)

- Folder editor hides containers held by another folder's specific regex (thankyou Joly0)
- Tick "Show other folders' regex matches" in Containers / VMs to see them
- Folder editor flags containers another folder's regex also matches
- Preview graphs now use Chart.js 4; moment is removed (CVE-2026-17495)
- Advanced preview arrow and popup now centre on the container icon
- Advanced preview border now matches the arrow on every side (thankyou Masterwish)
- Advanced preview graph no longer shows a scrollbar

## 2026.10.23.1 (beta)

- Resolved the width reset also drops the last-measured fallback snapshot
- Improved the spacing and layout of the variables tab
- Docker version labels are no longer cut off after Check for Updates

## 2026.10.14

- Advanced preview has a new Variables tab
- Unraid API integration additions: autostart toggle
- Settings autostart page no longer resets a wait changed elsewhere
- Unraid 7.4 compatibility improvements

## 2026.10.10.1 (beta)

- Advanced preview has a new Variables tab
- Unraid API integration additions: autostart toggle
- Settings autostart page no longer resets a wait changed elsewhere
- Unraid 7.4 compatibility improvements

## 2026.09.29

- FolderView Plus migration now supported, see readme for FV Plus backup import behaviours
- Significant debug package and error logging improvements
- Improved form error handling across settings pages
- Custom actions with non-English text or symbols no longer break the folder editor or fail to save
- User Script arguments containing &, #, %, + or ? now reach the script exactly as typed
- The error dialogs now provide an option to download a debug package
- Folder settings page minor update
- Settings autostart page now shows Unraid's loading logo during delayed page load

## 2026.09.24.4 (beta)

- Settings autostart page now shows Unraid's loading logo during delayed page load

## 2026.09.24.3 (beta)

- Folder settings page minor update

## 2026.09.24.2 (beta)

- Migration import dialogue improvements

## 2026.09.24.1 (beta)

- FolderView Plus migration now supported, see readme for FV Plus backup import behaviours
- Custom actions with non-English text or symbols no longer break the folder editor or fail to save
- User Script arguments containing &, #, %, + or ? now reach the script exactly as typed
- The error dialog now stays open when you click Download Debug Info

## 2026.09.23.1 (beta)

- Error banners now span the width above the list and appear correctly on the VMs and Dashboard pages
- Error banner text no longer squeezes beside the download link, and the error dialog stays open after a download
- Debug downloads are now named for the plugin, stamped in your local time, and record the theme in use
- Debug downloads now include the Dashboard's VM section, and your folders even when debug mode was never armed
- Refused settings saves and backup restores are now recorded in the error log

## 2026.09.22.1 (beta)

- Every error dialog and banner now has a Download Debug Info button
- Failed requests are captured even when debug mode was never armed
- Server-side errors are kept in a size-capped error.log that the debug download includes
- Debug downloads and the error log redact tokens, passwords and other secrets
- One set of rules now validates settings from the settings page, a backup restore and the existing settings file
- A backup can no longer persist unknown keys or invalid settings values
- Saving settings can no longer truncate settings.json
- One invalid value in a settings save now refuses the whole save
- A settings file that is not a settings map is refused rather than merged into

## 2026.09.20

- Folder information now loads successfully when the Docker autostart configuration file is missing.

## 2026.09.20.1 (beta)

- Folder information now loads successfully when the Docker autostart configuration file is missing.

## 2026.09.17

- Resolved issue with invalid characters in a container name blanking the Docker page
- Logs button on VMs with apostrophes in the name now works
- Containers sharing an image tag no longer show each other's update status
- Live CPU and memory stats now keep running if the CPU count request fails
- Add Folder button no longer duplicates when the page re-translates
- Folders that refused to delete can now be removed without freezing the page
- Failed backup imports are now rolled back instead of leaving folders half-restored
- Saving CSS settings now writes the stylesheet and the settings together, or neither
- Resolved issue where an unreadable or missing autostart file silently discarded start delays
- Start delays are now validated instead of being clamped or misread
- Folder ids are now escaped wherever they are written into the page
- Theme bundles can no longer write outside the plugin's styles folder, and the generated theme can't be switched off by hand
- Failed theme installs now leave the current theme in place, and declined themes are removed instead of left behind
- Theme folders are now recognised as disabled whatever the capitalisation, and the update check no longer leaves its button spinning
- Rounded and pill toggles no longer paint a dark track on light themes, and CSS Tool notes and number fields show a visible keyboard focus
- Remaining English text now follows your language setting

## 2026.09.17.1 (beta)

- Saving CSS settings is all or nothing
- The plugin's own generated theme can no longer be switched off by hand
- A container with an unreadable name no longer blanks the Docker page
- An autostart file that can't be read stops the save instead of dropping your start delays
- The theme update check no longer leaves its button spinning when the check fails
- Start delays that aren't whole seconds are refused instead of quietly changed

## 2026.09.16.1 (beta)

- A failed backup import is rolled back instead of leaving a half-restored config
- An unreadable autostart file is left alone, not rewritten as empty
- A malformed saved order no longer clears your existing order
- Theme bundles can only write inside the plugin's styles folder
- The Logs button works for VM names with an apostrophe
- The Docker tab keeps live stats when the CPU count request fails
- The Add Folder button is added once on the Docker and VM tabs
- Rounded and pill toggles no longer paint a dark track on light themes
- The CSS Tool's notes and number fields show keyboard focus
- Remaining English UI text now follows your language setting

## 2026.09.15.1 (beta)

- Containers that share an image tag no longer copy each other's update state
- A degraded Docker read can no longer trim your autostart file
- A folder that refused to delete can now be removed, and a failed delete no longer freezes the page
- Folder ids are validated and escaped wherever they are rendered
- A failed theme install leaves your current theme untouched, and name clashes, oversized files and broken links are refused rather than half-installed
- A theme declined at the external-URL warning is now removed
- Themes marked disabled are recognised whatever the capitalisation
- Backup restores and CSS settings now report a failed write
- The settings page and the CSS Tool's theme labels are translated

## 2026.08.28

- Containers assigned by a `folder.view3` Docker label (including Compose services) no longer override a folder you picked explicitly, and can't end up in two folders at once
- The folder editor and Autostart tab now show which folder a container really belongs to, including label and regex matches
- Folder and container/VM order is now written into backups, so importing a backup restores your layout
- Corrupt config files now fail safe instead of silently wiping folders or settings
- Uninstall now also clears leftover Docker/VM sort-order entries, including ones left by folder.view and folder.view2

## 2026.08.14

- Uninstalling now removes the plugin cleanly after previous version improvements
- Import Everything now accepts a folder.view2 backup file instead of rejecting it as invalid
- Container autostart order fixes

## 2026.08.01

- Full integration of a custom container autostart order. Defined in Plugin settings, now giving the option to override folder position order on the Docker page
- Improved Unraid API integration with native Docker organizer
- Blocked 'root' from being used as a folder name as this is used by Unraid's Docker organizer

## 2026.07.17

- New "Open WebUI" preview context — clicking a container's icon (or Dashboard tile) opens its WebUI in a new tab (#41)
- Containers explicitly assigned to a folder can no longer be captured by another folder's regex (#46)
- A "^" regex folder now works as a catch-all, collecting containers not assigned to or matched by any other folder
- A match-all regex no longer crashes the Dashboard folder render; a failing folder shows an error banner and the rest keep rendering (#47)
- Folder views no longer briefly flash the plain container/VM list before folders appear
- A missing fallback icon no longer causes endless 404 retries (unraid/webgui#2691)
- Editing a regex folder no longer permanently bakes its regex matches into the member list
- A degraded Docker read during a folder save can no longer wipe container autostart settings
- Failed folder-data loads reveal the native list immediately with a single error banner naming any broken folder

## 2026.07.08

- Autostart and config files can no longer be accidentally wiped or corrupted
- Security improvements and hardening
- UI loading, compatibility, error handling/reporting and backup-import improvements
- Package building and install-script improvements

## 2026.06.25

- Folders imported from folder.view2 now restore container/VM rename-tracking automatically on first load (no need to re-save each folder)

## 2026.06.23

- Reverted the Uptime column behaviour from the previous version
- Smoothed the folder-expand and view-toggle animations

## 2026.06.22

- More accurate and consistent live CPU/MEM stats
- Improved Docker table layout, scaling and scroll behaviour (Uptime column now defaults to out of immediate view, scroll to view it)
- Fixed a Firefox-only phantom horizontal scrollbar on the Docker table
- Improved WebUI links and container action buttons
- WebUI globe icon now shows for containers on "container:" network mode (e.g. routed through a VPN sidecar)
- Incognito and mobile popup fixes
- Assorted preview and dashboard fixes
- Enhanced debug logging

## 2026.06.13

- Security hardening for theme management
- More reliable folder previews and live stats on slow or interrupted connections
- Assorted preview, dashboard and compatibility fixes

## 2026.05.28.1

- Fix VM tab crash when a folder is named the same as a VM (folder vanished and the VM was left out of any folder)

## 2026.05.28

- Restart on a Dashboard docker folder now actually restarts containers
- Dashboard folder status icon now turns orange pause when every started container is paused, returns to play on resume
- Same pause-icon aggregation added to Docker tab and VM tab folder rows
- ReferenceError when triggering a custom action on a Dashboard folder configured with "Override default actions" (docker and VM)
- Restart no longer fires on stopped containers
- VM custom-action "Set Restart" mode now reboots running VMs
- Folder context menus now hide actions that wouldn't apply to any child (matches Unraid native per-container menu behaviour)

## 2026.05.24

- Updated German translation (thank you kennymc-c, #36)

## 2026.05.23

- New "Orange folder text on update" toggle for folders on the docker and dashboard page
- Dashboard orange-on-update is now its own pair of global toggles (Settings → Dashboard)
- Defaults page reorganised into Basic / Preview / Behavior sub-sections matching the Folder editor order
- Minor changes to folder settings page wording and order
- Fix: CSS preset accent color no longer overrides orange folder name on update

## 2026.05.21

- Add Advanced Preview popup (CPU/MEM graphs + quick actions) to Docker containers on the Dashboard
- Add Container/VM status indicator (play/square symbol or greyscale-stopped) for Only icon preview mode
- Add Delete folder button to the folder editor
- Defaults page now hides options irrelevant to the chosen Preview mode
- Various tooltip styling, theme-awareness, and reliability fixes

## 2026.05.15

- Fix Reset Order button (was silently broken by FV3's request interceptor)
- Folders now sort alphabetically when no manual order is set
- VM tab Reset Order also fixed

## 2026.05.07

- Fix folder editor failing to load when a container has no Docker labels

## 2026.05.02

- Uptime column now only appears as required
- Other various fixes/cleanup from this implementation

## 2026.04.30

- Docker table column lock and layout stability fixes
- Folder-name pill and chevron polish (Firefox border fix, CSS preset alignment, fluid resize)
- Advanced popup and dashboard toggle consistency
- Folder RAM total now respects per-container `--memory=` limits
- Richer debug JSON export for diagnostics
- Misc bug fixes and cross-plugin robustness

## 2026.04.17

- Minor 7.0.x compatibility fix

## 2026.04.14

- Unraid 7.0.x compatibility fixes
- Mobile advanced preview and tooltip improvements
- Atomic file writes and safer JSON handling
- Extend incognito mode to advanced preview tooltips
- CSS cleanup and layout fixes
- UI polish and bug fixes

## 2026.04.09

- Harden incognito mode: scrub volume paths, image tags, and registry prefixes in expanded rows

## 2026.04.08

- Fix preview clipping hiding containers due to sub-pixel rounding with custom CSS themes
- Fix row separator false row breaks from sub-pixel rounding
- Fix dashboard fullwidth panel row detection tolerance
- Compute VM name column width from actual icon and padding sizes
- Fix VM name column width selector (was targeting non-existent element)
- Fix incognito mode not hiding container registry/image info in "By:" fields
- Fix incognito auto-apply racing with folder creation on page load

## 2026.04.07

- Fix preset accent color overriding orange update-available text

## 2026.04.06

- Fix folder settings page toggles showing wrong state on load

## 2026.04.05

- Incognito mode: scrub volume paths, public IPv6, MACs, disk filenames, non-standard interfaces
- Incognito mode: VM previews now show "VM 1" instead of "Container 1"

## 2026.04.04

- Shared code extraction and CSS consolidation for improved maintainability
- GraphQL API integration with WebSocket stats and automatic PHP fallback
- Settings page modernization with folder defaults and full backup/restore
- CSS Tool with theme manager, presets, variables, and GitHub import
- Incognito mode for screenshot-safe sharing
- Pre-install cleanup for reliable upgrades
- VM detail row positioning fixes in folders
- Mobile and touch improvements

## 2026.04.01

- Sanitize debug exports

## 2026.03.30.2

- Add Folder button relocated next to Add Container/VM

## 2026.03.30.1

- Mobile UI improvements

## 2026.03.30

- Fix preview overflow causing table expansion for users with a large number of containers in a folder

## 2026.03.28.1

- Mobile: auto-scroll default preview to show hidden containers

## 2026.03.28

- Fix preview divider and wrapper vertical alignment
- Fix expand mode containers overlapping on page refresh
- Fix row separator timing on basic/advanced toggle
- Fix default folders wrapping on narrow screens
- Add Firefox scrollbar fallback
- Add expand row separator gap spacing
- Enhanced mobile UI

## 2026.03.27

- Fix multiple JS bugs
- Fix preview divider alignment across all overflow modes
- Smart overflow detection — scroll/expand only applied when content overflows
- Theme-aware custom action dialog
- Deduplicate API requests on page load

## 2026.03.24

- Row separator as configurable folder setting
- Fix containers ejected from folders after rename
- Preview borders adapt to advanced view row height
- Mobile device UI improvements
- Scroll overflow preview centering fix

## 2026.03.23.3

- Fix chevron position shift when expanding/collapsing folders

## 2026.03.23.2

- Dynamic folder name column width — expands/shrinks to fit folder name

## 2026.03.23.1

- More custom CSS support for inset style

## 2026.03.23

- Fix fullwidth panel appearing in wrong row after Started only toggle
- Fix chevron missing position styles after Started only toggle
- Fix dashboard fullwidth panel and chevron positioning after Started only toggle
- Add fv3-* CSS classes to all dashboard folder elements for custom themes
- Add fv3-standalone class for containers/VMs not in folders
- Fix dashboard alignment on narrow screens for inset, embossed, fullwidth layouts
- Fix expanded panel remnant when toggling Started only filter
- Fix chevron position after toggling Started only filter back
- Fix animation firing when disabled in dashboard settings
- Fix fullwidth panel ordering after Started only toggle
- Fix fullwidth chevron positioning to match inset layout
- Restore static chevron positioning for accordion and embossed layouts

## 2026.03.21

- Add Embossed dashboard layout style
- Add expand/collapse animation option for dashboard layouts
- Add CSS custom properties for inset and embossed panel theming

## 2026.03.20.2

- Inset quick collapse tweak

## 2026.03.20.1

- Fix inset panel chevron positioning and SVG border sizing

## 2026.03.20

- Add folder name clipping for inset layout when collapsed
- Fix fullwidth panel pushing non-folder items to wrong row
- Add fullwidth panel reflow on window resize
- Add 20 character warning for folder names to folder settings page

## 2026.03.19.2

- Fix fullwidth panel placement for expanded folders on dashboard

## 2026.03.19.1

- Fix dashboard settings race condition when switching layouts

## 2026.03.19

- Fix folder name/icon not vertically centered on Docker and VM pages
- Reorganize dashboard settings with Docker/VM section headings
- Convert Yes/No settings to Unraid-native On/Off toggle switches
- Fix chevron button alignment on Docker and VM pages
- Add Quick collapse (expand toggle) for non-Classic dashboard layouts
- Add per-folder preview overflow setting (Default / Expand Row / Scroll)
- Add responsive mobile breakpoints for dashboard child tiles
- Auto-width dashboard tiles for folders with 3 or fewer children
- Dynamic NAME column width on VM page
- Inset dashboard style improved

## 2026.03.17

- Add dashboard layout options: Classic, Full-width Panel, Accordion, Inset Panel
- Allow Unicode characters in folder names (CJK, Cyrillic, etc)

## 2026.03.16

- Fix folder editor tooltips
- Export now preserves folder order matching Docker/VM container page
- Add new CSS variables for customizable layout and colors
- Enhanced security: ID validation, JSON safety, file permissions
- Lazy-load libvirt to prevent crashes when VM manager unavailable

## 2026.03.07

- Allow custom CSS to override VM row alternating colors

## 2026.03.06

- Fix VM tab row alternating colors with folders
- Fix Compose Manager compatibility

## 2026.03.05

- Add per-container "Hide Preview" toggle in folder editor
- Center toggle alignment in folder editor table
- Restrict drag cursor to container name content

## 2026.03.04.1

- Fix cached scripts not refreshing after update
- Fix action buttons clipped on settings page on mobile
- Fix VM folder row markup
- Fix settings page button layout overflow

## 2026.03.04

- Minor security improvements to align with Unraid best practices
- Fix empty folder showing "3rd Party" label
- Fix invalid regex pattern in folder name input
- Note: Clear browser cache and refresh if Docker folders are not visible after update

## 2026.02.26

- Fix folder rendering crash for container names containing CSS special characters (e.g. periods, colons)

## 2026.02.24

- Add Docker Compose and 3rd Party container awareness for folders
- Fix false orange update text on Compose/3rd Party containers
- Fix autostart counting and toggle for non-dockerman containers
- Show stacked Compose + 3rd Party labels for mixed folders
- Fix tooltip operator precedence bug for update status
- Fix compose container duplicate on folder settings page
- Fix folder drag-and-drop for compose/3rd-party-only folders
- Improved folder expand button shifting when folder is toggled
- Dashboard folder/container names show orange text when updates available (per folder setting)
- Sort unsorted containers alphabetically on folder settings page

## 2026.02.19

- Fix container autostart with wait timer being disabled on tab switch

## 2026.02.17.1

- Fix folder export triggering Unraid external link warning

## 2026.02.17

- Fix VM folder collapse button not working (hardcoded colspan selector)
- Fix VM folder crash when regex is invalid
- Fix VM folder crash when a deleted VM is still in folder config
- Fix VM context menu crash during folder rebuild
- Fix VM folder action error messages showing boolean instead of text
- Use translated error title for VM folder actions

## 2026.02.16.1

- Fix VM folder column alignment and autostart toggle position

## 2026.02.16

- Rebrand from FolderView2 to FolderView3
- Docker label changed from folder.view2 to folder.view3
- Fix plugin settings page table alignment
- Remove deprecated container autostart order indicator

## 2026.02.15

- Fix VM folder image and name missing CSS classes on Dashboard

## 2026.02.11

- Add folder WebUI setting with context menu button
- Clean stale containers from autostart on page load and folder save

## 2026.02.10

- Fix autostart toggle race condition when toggling folder-level autostart
- Sync container autostart order to match folder settings layout
- Fix folders not loading after reordering containers
- Remove commented-out debug code and stale files

## 2026.02.09.1

- Fix dashboard showing wrong containers in folders

## 2026.02.09

- Fix folder autostart toggles showing OFF after plugin update
- Fix color reset button appearing below color swatch
- Change new folder defaults to all toggles OFF

## 2026.02.08

- Fix folder name wrapping in basic view
- Backward-compatible Docker Manager theme CSS for Unraid 6

## 2026.02.07

- Fix VM folder assignment bug
- Fix CPU/Memory text wrapping in advanced view
- Translation updates for de, es, it, pl, zh

## 2026.02.05

- Fix archive packaging structure

## 2026.02.04

- Split border and vertical bars into separate color pickers
- Border/bars color settings now nested under their toggles
- Fix expanded folder bottom border color

## 2026.02.03

- Fix folder CPU and Memory stats not updating in advanced view
- Fix Docker Compose containers not grouping into folders
- Fix Advanced Preview tooltip for all Unraid themes
- Fix folder settings page layout
- Remove missing Docker Manager CSS reference

## 2025.04.13

- Fix: Ongoing effort to get new verson to CA, renamed folder.view to folder.view2
- Fix: Merged Fix broken layout of container preview by @JohannesHo

## 2025.02.24

- Fix: removed old file that cuased folder to show in settings.

## 2025.02.22

- Fix for Unraid v7

## 2025.01.11.1

- Fix with issues

## 2025.01.11

- Add Polish translation
- Fix docker for unraid 7

## 2024.10.02

- Add french translation

## 2024.08.11

- fix: translation

## 2024.08.04

- fix: handle layout when number of overall columns changes by mtongnz
- Update es.json by elBelgg

## 2024.07.28

- fix: handle non dockerman webui templates
- fix: handle IP parse for containers without NetworkMode set.  remove duplicate parsing from previous commit.
- fix: remove duplicate setting of IP
- By: mtongnz

## 2024.04.30

- Update es language.

## 2024.01.22

- Fix undefined request for docker without icons.

## 2024.01.16 and 2024.01.16.1

- Fix for vms.

## 2024.01.15

- Custom action improvements.
- Remove update and force update buttons for non-dockerman containers.
- fix: ct info pulls data from template instead of labels.
- new classes for managed and unmanaged folders.
- small fix to vms.

## 2023.12.03

- Fixed an issue preventing folders from appearing when a container was before a folder.

## 2023.12.01.1

- Fix problem with order not being an array.

## 2023.12.01

- Update German translation.

## 2023.11.30

- Update Chinese translation.
- Small fix for VMs.

## 2023.11.28

- Ability to change the width of the names in the preview (by libook).
- Small fix for VMs.

## 2023.11.28

- Minor css addition.

## 2023.11.23

- Add Chinese translation.

## 2023.11.04

- WebUi and shell values are taken from labels if a template is not available.
- Fixed an issue with tolltipster.

## 2023.11.01

- Update German translation.
- Updated spanish translation.

## 2023.10.31

- Added the ability to translate the text in the plugins tab.
- Added the ability to run custom script in the foreground (sync)

## 2023.10.21

- Updated spanish translation.

## 2023.10.20.1

- HTML IS NOT A PROGRAMMING LANGUAGE.
- Browser not detecting p tag as whole block around a translation.

## 2023.10.20

- Fixed translation not always working on chromium based browsers.

## 2023.10.19.2

- Updated spanish translation.

## 2023.10.19.1

- Added spanish translation.

## 2023.10.19

- Custom action fixes.

## 2023.10.09.1

- Update German translation.

## 2023.10.09

- Fixed autostart icon on Gray and Azure themes.
- Changed autostart order icon.

## 2023.10.04

- Target blan on repo tooltip.
- Fixed import of folder.

## 2023.10.03

- Fixed issue with tooltip not opening.
- Fixed issue with too much ports with advanced view.

## 2023.09.30.2

- Fixed CSS.

## 2023.09.30.1

- Update German translation + fix English typo.

## 2023.09.30

- Added custom events.
- Updated EN and IT translation for the new version.
- Changed the custom CSS import method.
- Added custom scripts event.
- Bringed VM tab to par with docker functionality where possible.
- Updated dev guide and templates.

## 2023.09.23.1

- Update German translation.

## 2023.09.22.1

- Same as 2023.09.22 but also fro wrappers.

## 2023.09.22

- Added classes to describe autostart status (see templates).

## 2023.09.21

- Added Deutsche translation.

## 2023.09.20

- Added autostart class for docker conainers.
- Reordered shortcut icons on dokcer tab.

## 2023.09.17.1

- Same fix of 2023.09.17 but for a specific case.

## 2023.09.17

- Hopefully fixed an issue with template detection and WebUi missing.

## 2023.09.15.2

- Fixed an issue with webui template string not being used right

## 2023.09.15.1

- Fixed an issue with php global variables

## 2023.09.15

- Added an advanced context menu for the docker preview.
- Added support for internationalization(i18n).
- Added a button to open the console in the preview, alongside the button for opening the webui and logs.
- Added the ability to add containers to a folder by using docker labels (folder.view3).
- Added a button in the header to verify the autostart order.
- Fixed plugin giving error when installing without internet.

## 2023.08.20

- Fixed another issue with expanded folders

## 2023.08.19

- Fixed an issue with expanded folders and update column hidden
- Hide update column with vms folder

## 2023.08.18.1

- Fixed an issue with expanded folders

## 2023.08.18

- Updated template for the custom CSS, now vertical divider is present even for the last element
- Backend code cleanup
- Action function reworked

## 2023.08.17

- Added the option to remove the update column
- Fixed the issue where expanded folder weren't remaining open after an action
- Update column rework, now it functions exactly how the normal container does

## 2023.08.16

- Updated the link to folder icon in the folder creation/editing page

## 2023.08.15

- Fixed cpu load bars on docker advanced view

## 2023.08.11

- Added a div insite the folder-name td

## 2023.08.09.1

- Preview vertical bars now follows the color of the preview border

## 2023.08.09

- Fixed caching problem
- Expanded folder bottom border now follows the color of the preview border

## 2023.08.08

- CSS fix

## 2023.08.07.1

- CSS fix

## 2023.08.07

- Custom CSS in the settings
- Added custom classed for the folders
- Added vertical divider in the folder preview
- Now folder load faster
- NEW preview method, the list, it groups container/VM by 2

## 2023.08.06

- Fixed a bug in the dasboard

## 2023.08.04.1

- Same fix of previous version on VM and Dashboard
- QoL on docker tab

## 2023.08.04

- Fix a small issue with new containers and iterating over the order

## 2023.08.02

- Renamed the pages to the updated plugin name
- Added import, export and clear in the settings
- Folders now remain open when making changes to docker/VM/dashboard, if opened before
- Fixed debug mode parsing error
- Now the border setting is visible even when no preview is selected
- Now the setting reflect the old setting behavior in the docker/Vm pages

## 2023.08.01

- Fixed folder load on the docker tab
- added ability to enable/disable border on the docker/vm tab
- added the ability to change the color of the border on the docker/vm tab
- ability to start, stop, pause, resume, restart, Hibernate and force stop all VMs in a folder
- rework ability to start, stop, pause, resume, restart, update and force update all containers in a folder

## 2023.07.31.1

- hotfix, a call to function was renamed wrongly

## 2023.07.31

- order rework
- ability to start, stop, pause, resume, restart, update and force update all containers in a folder
- added a counter of started container when a folder is marked as started

## 2023.07.28

- Fixed am issue where folder were offsetting index on the grabbing
- A little CSS work, is still really hard
- UX on the folder creation/edit page
- debug mode
- ability to set the folder icon from a docker container or VM

## 2023.07.27.1

- Bug fix
- New container/vm now are counted in the order

## 2023.07.27

- VM now WORK!

## 2023.07.26.1

- Bug fix

## 2023.07.26

- Initial Release
