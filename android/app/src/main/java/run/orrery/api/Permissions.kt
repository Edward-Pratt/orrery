// What the logged-in user may do (`Me.can`), the hub's rule as the dashboard's `Session.can` has it: an owner holds
// everything; else a permission held for every server (`servers` null), or on that server. Hiding an action is never
// the check: the hub refuses anyway.
package run.orrery.api

fun Me.can(permission: String, server: String? = null): Boolean =
    owner || permissions.any { it.permission == permission && (it.servers == null || (server != null && server in it.servers)) }
