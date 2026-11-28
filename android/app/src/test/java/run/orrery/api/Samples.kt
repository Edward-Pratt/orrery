// The hub's contract sample (hub/test/fixtures/api-samples.json, a test resource) as the App's models, for tests that
// want real-shaped data: `Samples.servers`, `Samples.services`, `Samples.integrations`.
package run.orrery.api

import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.jsonObject

object Samples {
    private val json = HubJson.parseToJsonElement(javaClass.classLoader!!.getResource("api-samples.json")!!.readText()).jsonObject
    val servers: List<ServerCard> = HubJson.decodeFromJsonElement(ListSerializer(ServerCard.serializer()), json.getValue("servers"))
    val services: List<ServiceStatus> = HubJson.decodeFromJsonElement(ListSerializer(ServiceStatus.serializer()), json.getValue("services"))
    val checks: List<CheckStatus> = HubJson.decodeFromJsonElement(ListSerializer(CheckStatus.serializer()), json.getValue("checks"))
    val hosts: List<HostNow> = HubJson.decodeFromJsonElement(ListSerializer(HostNow.serializer()), json.getValue("hosts"))
    val integrations: Integrations = HubJson.decodeFromJsonElement(Integrations.serializer(), json.getValue("integrations"))
    val raw = json
}
