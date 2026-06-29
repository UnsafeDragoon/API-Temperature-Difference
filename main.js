import 'dotenv/config';
import * as z from 'zod';
import { tool } from '@langchain/core/tools';
import { ChatOpenRouter } from '@langchain/openrouter';
import { HumanMessage, ToolMessage } from '@langchain/core/messages';


// --- Define a tool ---
const subtract = tool(
    async ({ a, b }, config) => {
        if (config?.writer) config.writer(`➖ Subracting ${a} and ${b}!\n`);
        return String(a - b);
    },
    {
        name: 'subtract',
        description: 'Subtract two numbers together, a - b.',
        schema: z.object({
            a: z.number().describe('The first number'),
            b: z.number().describe('The second number'),
        }),
    }
);

const getWeather = tool(
    async ({ latitude, longitude }, config) => {
        //console.log(`[tool called] getWeather(${latitude}, ${longitude})`);
        if (config?.writer) config.writer(`🌍 Fetching weather for (${latitude}, ${longitude})...\n`);
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,wind_speed_10m&temperature_unit=fahrenheit`;
        const res = await fetch(url);
        const data = await res.json();
        if (config?.writer) config.writer(`✅ Weather data received.\n`);
        const current = data.current;
        return {temperature: current.temperature_2m, wind_speed: current.wind_speed_10m};
    },
    {
        name: 'get_weather',
        description: 'Get the current temperature and wind speed for a location given its latitude and longitude.',
        schema: z.object({
            latitude: z.number().describe('Latitude of the location'),
            longitude: z.number().describe('Longitude of the location'),
        }),
    }
);


async function processResponse(response) {

    // Model requested tools
    messages.push(response);

    for (const toolCall of response.tool_calls) {

        let result;

        switch (toolCall.name) {

            case "subtract":
                result = await subtract.invoke(toolCall, {
                    writer: (text) => process.stdout.write(text),
                });
                break;

            case "get_weather":
                result = await getWeather.invoke(toolCall, {
                    writer: (text) => process.stdout.write(text),
                });
                break;

            default:
                throw new Error(`Unknown tool: ${toolCall.name}`);
        }


        messages.push(
            new ToolMessage({
                content:
                    typeof result === "string"
                        ? result
                        : JSON.stringify(result),
                tool_call_id: toolCall.id,
            })
        );
    }


    // Ask model again after tools
    const nextResponse = await modelWithTools.invoke(messages);

    if (nextResponse.tool_calls?.length) {
        await processResponse(nextResponse);
        return;
    }

    // Final answer: stream it
    process.stdout.write("\nFinal answer: ");

    const stream = await modelWithTools.streamEvents(messages, {
        version: "v2",
    });

    for await (const event of stream) {
        if (event.event === "on_chat_model_stream") {
            const chunk = event.data?.chunk?.content;

            if (chunk) {
                process.stdout.write(chunk);
            }
        }
    }

    console.log("\n");
}


// --- Set up the model and bind the tool ---
const model = new ChatOpenRouter({
    model: 'google/gemma-4-31b-it',
    apiKey: process.env.OPENROUTER_API_KEY,
});

const modelWithTools = model.bindTools([subtract, getWeather]);

// --- Send a message that should trigger the tool ---
const messages = [
    new HumanMessage(
        "I would like to know the current weather in Santa Cruz, California, and then subtract it by the current weather in Fresno, California."
    ),
];

const response = await modelWithTools.invoke(messages);

await processResponse(response);