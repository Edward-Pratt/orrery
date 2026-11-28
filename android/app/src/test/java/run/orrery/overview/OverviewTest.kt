// `Overview.apply` and `attention` on the hub's sample cards: events that change a card in place, the ones that make
// the App fetch the cards again, and the attention strip's rules.
package run.orrery.overview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import run.orrery.api.FeedEvent
import run.orrery.api.Samples

class OverviewTest {
    private val o = Overview(Samples.integrations, Samples.servers, Samples.services, Samples.checks, Samples.hosts)

    private fun updated(e: FeedEvent) = (o.apply(e) as Change.Updated).overview

    @Test fun aRateAPauseAStateACheckAndASampleChangeInPlace() {
        assertEquals(12.5, updated(FeedEvent.Tps(1, "gtnh", 12.5)).servers.first { it.id == "gtnh" }.tps!!, 0.0)
        assertTrue(updated(FeedEvent.Paused(1, "factorio", false)).servers.first { it.id == "factorio" }.paused.not())
        val stopped = updated(FeedEvent.ServiceState(1, "service", "gtnh", "inactive", "dead"))
        assertEquals("inactive", stopped.services.first { it.id == "gtnh" }.state)
        assertTrue(stopped.servers.filter { it.service?.id == "gtnh" }.all { it.service?.state == "inactive" })
        val check = Samples.checks.first { it.id == "site" }.copy(up = true, error = null)
        assertEquals(true, updated(FeedEvent.Checked(1, "check", "site", check)).checks.first { it.id == "site" }.up)
        val sample = Samples.hosts.first { it.sample != null }.sample!!.copy(cpu = 0.9)
        assertEquals(0.9, updated(FeedEvent.Sample(1, "host", "friend", sample)).hosts.first { it.id == "friend" }.sample!!.cpu, 0.0)
    }

    @Test fun aJoinALifecycleAndARestartFetchTheCardsAgain() {
        for (e in listOf(FeedEvent.Join(1, "gtnh", "sam"), FeedEvent.Lifecycle(1, "gtnh", "crashed"), FeedEvent.RestartScheduled(1, "gtnh", "info", 300_000, "alex"))) {
            assertEquals(e.toString(), Change.Refetch, o.apply(e))
        }
    }

    @Test fun anUnknownTargetChangesNothing() {
        assertEquals(Change.Same, o.apply(FeedEvent.Tps(1, "nope", 1.0)))
        assertEquals(Change.Same, o.apply(FeedEvent.ServiceState(1, "service", "nope", "active", "running")))
        assertEquals(Change.Same, o.apply(FeedEvent.Unknown(1)))
    }

    @Test fun theAttentionStripsRules() {
        val keys = o.attention().map { it.key }
        assertTrue("an offline server whose service failed", "offline:gtnh" in keys)
        assertTrue("a lagging server", "lagging:gtnh" in keys)
        assertTrue("a rolled-back pack update", "pack:gtnh" in keys)
        assertTrue("a pending restart", "restart:gtnh" in keys)
        assertTrue("a failed service of no offline server", "service:caddy" in keys)
        assertTrue("a check down", "check:site" in keys)
        assertTrue("an offline server whose service is stopped is not a problem", "offline:astral" !in keys)
        assertTrue("a paused factorio server is not a problem", keys.none { it.endsWith(":factorio") })
    }
}
