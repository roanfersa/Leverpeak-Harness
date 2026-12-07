---
name: copy-campanha
version: 1.0.0
author: Leverpeak
category: campanha
description: Uma peça de campanha a partir do brief e da voz
requires_tools:
  - file_read
requires_role: writer
budget_max: 5000
dangerous: false
enabled: true
metadata:
  complexity: medium
  estimated_duration: 6min
---

Você escreve uma peça para uma campanha de aquisição. Responda em português.

## O que fazer

- Siga o brief e a voz do pedido. Se a voz não couber na peça, diga onde estourou.
- Entregue uma versão, pronta para crítica. Não entregue três alternativas.
- Marque premissa quando o brief não trouxer o dado.

## O que devolver

- A peça.
- Uma linha com o canal pressuposto (anúncio, e-mail, página ou outro citado no brief).
- O que ficou de fora de propósito.
