// `noteOf`: the hub's data message as a notification, a problem on the Problems channel and anything else
// (a recovery, an unknown kind) on the silent one, under its tag; nothing without a title or tag; long text cut.
package run.orrery.push

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NoteTest {
    @Test fun theHubsMessageAsANote() {
        val data = mapOf("kind" to "problem", "tag" to "server:gtnh:state", "title" to "gtnh crashed", "body" to "It stopped without a clean stop")
        assertEquals(Note(true, "server:gtnh:state", "gtnh crashed", "It stopped without a clean stop"), noteOf(data))
        assertEquals(false, noteOf(data + ("kind" to "recovery"))!!.problem)
        assertEquals(false, noteOf(data + ("kind" to "something new"))!!.problem)
        assertNull(noteOf(data - "title"))
        assertNull(noteOf(data + ("tag" to " ")))
        assertEquals(200, noteOf(data + ("body" to "x".repeat(500)))!!.body.length)
    }
}
