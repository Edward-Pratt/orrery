// The hub's API contract sample (hub/test/fixtures/api-samples.json, written by hub/test/api-samples.ts) decoded
// with the App's models: every section has a model, every sample decodes, no event the App reads falls to `Unknown`,
// every push data message makes a notification, and a sample missing a field the hub always sends is refused (the
// models are strict).
package run.orrery.api

import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Test

class ContractTest {
    private val samples: JsonObject = HubJson.parseToJsonElement(
        checkNotNull(javaClass.classLoader!!.getResource("api-samples.json")) { "the hub's api-samples.json is not a test resource" }.readText(),
    ).jsonObject

    private val models: Map<String, KSerializer<*>> = mapOf(
        "me" to ListSerializer(Me.serializer()),
        "appSession" to AppSession.serializer(),
        "appDevice" to ListSerializer(AppDeviceAnswer.serializer()),
        "integrations" to Integrations.serializer(),
        "servers" to ListSerializer(ServerCard.serializer()),
        "services" to ListSerializer(ServiceStatus.serializer()),
        "checks" to ListSerializer(CheckStatus.serializer()),
        "hosts" to ListSerializer(HostNow.serializer()),
        "serviceAction" to ListSerializer(ServiceActionAnswer.serializer()),
        "backupNow" to CommandOutput.serializer(),
        "events" to ListSerializer(FeedEvent.serializer()),
        "push" to ListSerializer(MapSerializer(String.serializer(), String.serializer())),
    )

    @Test
    fun everySectionHasAModel() {
        assertEquals(samples.keys, models.keys)
    }

    @Test
    fun everySampleDecodes() {
        for ((section, model) in models) HubJson.decodeFromJsonElement(model, samples.getValue(section))
    }

    @Test
    fun noEventTheAppReadsIsUnknown() {
        val events = HubJson.decodeFromJsonElement(ListSerializer(FeedEvent.serializer()), samples.getValue("events"))
        assertEquals(samples.getValue("events").jsonArray.size, events.size)
        assertFalse(events.any { it is FeedEvent.Unknown })
    }

    @Test
    fun everyPushIsANote() {
        val pushes = HubJson.decodeFromJsonElement(ListSerializer(MapSerializer(String.serializer(), String.serializer())), samples.getValue("push"))
        assertEquals(listOf(true, false), pushes.map { run.orrery.push.noteOf(it)!!.problem })
    }

    @Test
    fun aMissingFieldIsRefused() {
        val card = samples.getValue("servers").jsonArray[0].jsonObject
        for (field in listOf("name", "restart", "service", "features")) {
            val broken = JsonArray(listOf(JsonObject(card - field)))
            assertThrows(field, Exception::class.java) { HubJson.decodeFromJsonElement(ListSerializer(ServerCard.serializer()), broken) }
        }
        val event = samples.getValue("events").jsonArray.first { (it as JsonObject)["type"].toString() == "\"join\"" }.jsonObject
        assertThrows(Exception::class.java) { HubJson.decodeFromJsonElement(FeedEvent.serializer(), JsonObject(event - "player") as JsonElement) }
    }
}
