"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BriefBox, PEDIDO_HANDOFF } from "./brief-box";

// The home page's brief box hands the text to the desk through session
// storage, so it never lands in a URL.
export function HomeBrief() {
    const router = useRouter();
    const [pedido, setPedido] = useState("");
    return (
        <BriefBox
            value={pedido}
            onChange={setPedido}
            submitLabel="Montar campanha"
            onSubmit={() => {
                window.sessionStorage.setItem(PEDIDO_HANDOFF, pedido.trim());
                router.push("/campanha/");
            }}
        />
    );
}
