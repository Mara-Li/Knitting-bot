# Configuration

The `/config` command opens the Magnette configuration panel. It has no option: everything is set in the panel, and every change is saved right away.

The **Pages** selector, at the bottom of the panel, switches between pages. Each page ends with the bot's **current behavior**: **who** is added, **where** and **when**. The panel closes after 10 minutes without activity, and after 15 minutes at most; run `/config` again to reopen it.

## 🎯 Filters

![img.png](../_media/config/filter.png)

Limit adding to some roles or channels:
- **Only some roles**: only members with a followed role are added.
- **Only some channels**: only threads in followed channels[^1] are updated.
- **Roles limited to some channels**: each role is only added in the channels linked to it. This filter can't be used with the two others.

With no filter, everyone who can see a thread is added, except ignored roles and channels.

Enabling a filter whose list is empty opens that list in the **Roles & channels** page: while it's empty, nobody is added.

## 📋 Roles & channels

![img.png](../_media/config/role_channels.png)

Choose the followed or ignored roles and channels. Only the lists used by the active filters are shown:

| List | Used when |
|---|---|
| Followed roles | **Only some roles** is enabled |
| Ignored roles | **Roles limited to some channels** is disabled (they win over followed roles) |
| Followed channels | **Only some channels** is enabled |
| Ignored channels | **Only some channels** is disabled |
| Roles linked to channels | **Roles limited to some channels** is enabled |
| Roles ignored in some channels | **Roles limited to some channels** is disabled |

The other lists stay reachable with the **Show inactive lists** option of the selector: they will apply if you change the filters.

Channels include categories, text channels, forums and threads. Following or ignoring a category or a forum applies to all their threads.

An item can't be both followed and ignored: adding it to a list removes it from the other.

Discord selectors are limited to 25 items per submission: beyond that, the list is split into pages (◀ ▶), and a new page appears when the last one is full. If you pick more than 25 items in one selector, Discord rejects the submission and nothing is saved.

To add many items at once, the **➕ Bulk add** button opens a window with 5 selectors, up to 125 items per submission. Items already in the list are skipped, and the list is paginated automatically.

For roles linked to channels, the list shows how many channels each role has; pick a role to see and edit its channels.

For many threads, prefer their category or forum: a single item applies to all their threads.

## ⚡ Triggers

![img.png](../_media/config/triggers.png)

Choose when the bot adds members:
- A thread is created.
- The permissions of a channel, category or forum change.
- The roles of a member change (requires the **View Audit Log** permission).
- A member joins the server.

**Manual mode** disables all these events: threads are then only updated with [`/update`](update.md).

## ⚙️ General

![img.png](../_media/config/general.png)

- **Log channel**: channel where Magnette reports the members it adds. Clear the selector to disable logs.
- **Language**: language of the logs and of the panel.
- **Pin the message**: pin the bot message in each thread (see below).
- **Bot message**: the **Edit** button opens a window to change the message (*placeholder*) sent in threads. Leave it empty to use the default `_ _`. Emojis from other servers are not supported.

### Pin the message

The bot sends a message (`_ _` by default) in the thread, then edits it to add members without mentioning them. On later updates, it reuses this message, whose id is saved.

In rare cases, the message can't be found even though it exists. Pinning the message makes it easier to find.

> [!caution]
> If the message is found neither in the database nor in the pinned messages, the bot looks for it in the last messages of the thread. If it still isn't found, a new message is sent.

[^1]: Channels include here threads, text channels, forums and categories.
