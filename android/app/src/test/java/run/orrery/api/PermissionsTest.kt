// `Me.can`: an owner holds everything; else a permission held for every server, or on that server only.
package run.orrery.api

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PermissionsTest {
    @Test fun theHubsRule() {
        assertTrue(Me("u", "alex", true, emptyList()).can("servers.control", "gtnh"))
        val vic = Me("u", "vic", false, listOf(PermissionHeld("servers.control", listOf("gtnh")), PermissionHeld("services.control", null)))
        assertTrue(vic.can("servers.control", "gtnh"))
        assertFalse(vic.can("servers.control", "astral"))
        assertFalse(vic.can("servers.control")) // held on one server is not held unscoped
        assertTrue(vic.can("services.control"))
        assertTrue(vic.can("services.control", "astral"))
        assertFalse(vic.can("deploys"))
    }
}
