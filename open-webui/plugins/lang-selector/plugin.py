from pydantic import BaseModel, Field
from typing import Literal

class Filter:
    class UserValves(BaseModel):
        language_profile: Literal["pl", "en"] = Field(
            default="en",
            description="Wybierz język odpowiedzi",
            json_schema_extra={"input": {"type": "select", "options": [
                {"value": "pl", "label": "Polish"},
                {"value": "en", "label": "English"}
            ]}}
        )

    def __init__(self):
        pass

    async def inlet(self, body: dict, __user__: dict) -> dict:
        # Read user valve value
        valves = __user__.get("valves")
        if not valves:
            return body

        profile = getattr(valves, "language_profile", None)
        if not profile:
            return body

        # Inject system prompt at start of messages if not already present
        messages = body.get("messages", [])
        if not messages:
            return body

        # Avoid duplicate injection: check first system message
        system_prompt = ""
        if profile == "pl":
            system_prompt = "Odpowiadaj zawsze po polsku. Używaj polskiego języka w całej odpowiedzi."
        elif profile == "en":
            system_prompt = "Answer always in English. Use English language throughout your response."

        if not system_prompt:
            return body

        # Check if first message is system and contains our marker
        first = messages[0]
        if first.get("role") == "system" and system_prompt in str(first.get("content", "")):
            return body

        # Prepend system prompt
        # If first message is already system, prepend to it
        if first.get("role") == "system":
            existing = str(first.get("content", ""))
            new_content = f"{system_prompt}\n\n{existing}"
            first["content"] = new_content
        else:
            # Insert new system message at beginning
            messages.insert(0, {"role": "system", "content": system_prompt})

        body["messages"] = messages
        return body