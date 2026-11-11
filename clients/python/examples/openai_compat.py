"""Example of the OpenAI-compatible helpers in the Revo SDK."""

import os

from revo import (
    OpenAIChatMessage,
    OpenAIRevoOptions,
    RevoClient,
)


def main() -> None:
    base_url = os.getenv("REVO_BASE_URL", "http://localhost:8080")
    api_key = os.getenv("REVO_API_KEY")
    model = os.getenv("REVO_OPENAI_MODEL", "revo-chat")
    prompt = os.getenv("REVO_OPENAI_PROMPT", "Summarize Revo's strengths in two sentences.")
    stream = os.getenv("REVO_STREAM", "0") == "1"

    client = RevoClient(base_url=base_url, api_key=api_key)
    try:
        models = client.list_openai_models()
        print(f"OpenAI-compatible models: {len(models)}")
        for entry in models[:10]:
            print(f"  - {entry.id}")

        messages = [OpenAIChatMessage(role="user", content=prompt)]
        options = OpenAIRevoOptions(research_strategy="standard")

        if stream:
            print()
            print("Streaming response:")
            for chunk in client.stream_chat_completion(
                messages,
                model=model,
                include_usage=True,
                revo_options=options,
            ):
                if chunk.choices and chunk.choices[0].delta and chunk.choices[0].delta.content:
                    print(chunk.choices[0].delta.content, end="", flush=True)
            print()
            return

        completion = client.create_chat_completion(
            messages,
            model=model,
            revo_options=options,
        )
        print()
        print(completion.choices[0].message.content)
        if completion.usage:
            print(f"Tokens: {completion.usage.total_tokens}")
    finally:
        client.close()


if __name__ == "__main__":
    main()
