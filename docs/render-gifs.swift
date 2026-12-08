import AppKit
import Foundation

let width = 960
let height = 540
let paper = color(0x2A2623)
let card = color(0x342F2B)
let ink = color(0xF3EFE6)
let muted = color(0xB7AFA4)
let line = color(0x4A433C)
let primary = color(0xE0C4A0)
let accent = color(0x3E362F)
let sidebar = color(0x221F1C)
let onPrimary = color(0x2A2623)

let titleFont = NSFont.systemFont(ofSize: 28, weight: .semibold)
let bodyFont = NSFont.systemFont(ofSize: 15, weight: .regular)
let smallFont = NSFont.systemFont(ofSize: 13, weight: .medium)
let labelFont = NSFont.systemFont(ofSize: 18, weight: .semibold)

func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> NSColor {
  NSColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: alpha)
}
func rect(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> NSRect {
  NSRect(x: x, y: CGFloat(height) - y - h, width: w, height: h)
}
func roundRect(_ r: NSRect, _ radius: CGFloat, _ fill: NSColor, _ stroke: NSColor? = nil) {
  let path = NSBezierPath(roundedRect: r, xRadius: radius, yRadius: radius)
  fill.setFill()
  path.fill()
  if let stroke { stroke.setStroke(); path.lineWidth = 1; path.stroke() }
}
func text(_ value: String, _ r: NSRect, _ font: NSFont, _ fill: NSColor, _ align: NSTextAlignment = .left) {
  let style = NSMutableParagraphStyle()
  style.alignment = align
  style.lineBreakMode = .byWordWrapping
  value.draw(in: r, withAttributes: [.font: font, .foregroundColor: fill, .paragraphStyle: style])
}

func frameImage(_ draw: () -> Void) -> NSBitmapImageRep {
  let space = CGColorSpaceCreateDeviceRGB()
  guard let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { exit(1) }
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
  paper.setFill()
  NSRect(x: 0, y: 0, width: width, height: height).fill()
  draw()
  NSGraphicsContext.restoreGraphicsState()
  guard let image = ctx.makeImage() else { exit(1) }
  return NSBitmapImageRep(cgImage: image)
}

func savePNG(_ rep: NSBitmapImageRep, _ path: String) {
  guard let png = rep.representation(using: .png, properties: [:]) else { exit(1) }
  try! png.write(to: URL(fileURLWithPath: path))
}
func shell(_ arguments: [String]) {
  let task = Process()
  task.executableURL = URL(fileURLWithPath: "/usr/bin/env")
  task.arguments = arguments
  try! task.run()
  task.waitUntilExit()
  if task.terminationStatus != 0 { exit(task.terminationStatus) }
}

func field(_ title: String, _ value: String, _ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ dim: Bool = false) {
  text(title, rect(x, y, w, 16), smallFont, muted)
  roundRect(rect(x, y + 18, w, h), 8, card, line)
  text(value, rect(x + 12, y + 26, w - 24, h - 14), bodyFont, dim ? muted : ink)
}

func chrome() {
  sidebar.setFill()
  NSRect(x: 0, y: 0, width: 168, height: height).fill()
  text("Leverpeak", rect(16, 22, 136, 24), labelFont, ink)
  let items = ["Mesa", "Time", "Playbooks", "Agenda", "Ajustes"]
  for (index, item) in items.enumerated() {
    let y = 70 + CGFloat(index) * 36
    if index == 0 { roundRect(rect(8, y - 6, 152, 32), 8, accent) }
    text(item, rect(20, y, 130, 20), bodyFont, index == 0 ? ink : muted)
  }
  line.setFill()
  NSRect(x: 168, y: CGFloat(height) - 40, width: CGFloat(width) - 168, height: 1).fill()
}

let actions = [
  ("Pesquisa", "Fontes, lacunas e o que muda a peça."),
  ("Copy", "Uma peça, pronta para crítica."),
  ("Crítica", "O que foge da voz, sem reescrever a peça."),
  ("Publicar", "Peça final. Só segue depois da confirmação."),
]

func mesa(frame: Int) -> NSBitmapImageRep {
  let brief = frame < 8 ? "" : "Quem abre a conta pela primeira vez. Uma peça, sem promessa de rendimento."
  let voice = frame < 16 ? "" : "Curta. Sem jargão."
  let lit = frame < 28 ? -1 : min(3, (frame - 28) / 10)
  let asking = frame >= 68
  return frameImage {
    chrome()
    text("Mesa da campanha", rect(188, 56, 420, 32), titleFont, ink)
    field("Nome do ciclo", "Lançamento de maio", 188, 100, 500, 32)
    field("Brief", brief.isEmpty ? "Para quem é, e o que não pode ser dito." : brief, 188, 158, 500, 48, brief.isEmpty)
    field("Voz", voice.isEmpty ? "Como a marca fala." : voice, 188, 230, 500, 32, voice.isEmpty)
    for index in 0..<4 {
      let col = CGFloat(index % 2)
      let row = CGFloat(index / 2)
      let box = rect(188 + col * 256, 290 + row * 72, 244, 64)
      let on = index == lit
      roundRect(box, 8, on ? accent : card, on ? primary : line)
      text(actions[index].0, rect(box.minX + 12, 300 + row * 72, 220, 22), labelFont, on ? primary : ink)
      text(actions[index].1, rect(box.minX + 12, 324 + row * 72, 220, 28), smallFont, muted)
    }
    roundRect(rect(716, 56, 220, 110), 10, card, line)
    text("Custo do ciclo", rect(730, 70, 190, 22), labelFont, ink)
    text(asking ? "$0.04 · 1.240 tokens" : "Aparece quando o ciclo existe.", rect(730, 104, 190, 40), smallFont, muted)
    roundRect(rect(716, 180, 220, 150), 10, card, line)
    text("Time", rect(730, 194, 190, 22), labelFont, ink)
    text("O radar enche quando um ciclo está em execução.", rect(730, 226, 190, 60), smallFont, muted)
    if asking {
      roundRect(rect(230, 150, 520, 220), 12, card, primary)
      text("Publicar esta peça?", rect(250, 170, 480, 32), titleFont, ink)
      text("A mesa só envia o playbook depois deste sim. O harness prepara a peça final e para.", rect(250, 214, 480, 56), bodyFont, muted)
      roundRect(rect(330, 300, 130, 40), 8, accent, line)
      roundRect(rect(476, 300, 230, 40), 8, primary)
      text("Voltar", rect(330, 310, 130, 22), bodyFont, ink, .center)
      text("Enviar peça final", rect(476, 310, 230, 22), bodyFont, onPrimary, .center)
    }
  }
}

func ciclo(frame: Int) -> NSBitmapImageRep {
  let step = min(3, frame / 12)
  let dollars = frame < 36 ? 0.0 : min(0.04, Double(frame - 36) * 0.002)
  let tokens = frame < 36 ? 0 : min(1240, (frame - 36) * 62)
  let labels = ["Mesa", "Gateway", "Playbook", "Canal"]
  let details = ["/mesa", ":8080", "pesquisa-campanha", "execução durável"]
  return frameImage {
    text("Leverpeak", rect(36, 28, 200, 18), smallFont, primary)
    text("Um ciclo", rect(36, 48, 400, 36), titleFont, ink)
    text("O pedido sai da mesa com o playbook no campo skill.", rect(36, 96, 700, 24), bodyFont, muted)
    for index in 0..<4 {
      let x = 36 + CGFloat(index) * 230
      let on = index <= step
      roundRect(rect(x, 160, 210, 92), 10, on ? accent : card, on ? primary : line)
      text(labels[index], rect(x + 16, 176, 178, 24), labelFont, ink)
      text(details[index], rect(x + 16, 208, 178, 22), smallFont, on ? primary : muted)
    }
    roundRect(rect(36, 300, 888, 168), 12, card, line)
    text("Custo do ciclo", rect(56, 320, 300, 24), labelFont, ink)
    if frame < 36 {
      text("O custo aparece quando este ciclo existe no gateway.", rect(56, 360, 700, 24), bodyFont, muted)
    } else {
      let money = String(format: "$%.2f", dollars)
      text("\(money)  ·  \(tokens) tokens", rect(56, 360, 500, 28), titleFont, ink)
      text("Papel research. O Temporal guarda o ciclo se o processo cair.", rect(56, 408, 760, 24), bodyFont, muted)
    }
  }
}

let root = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "docs/media")
let frames = root.appendingPathComponent("frames")
try? FileManager.default.removeItem(at: frames)
try! FileManager.default.createDirectory(at: frames, withIntermediateDirectories: true)

func render(_ name: String, _ count: Int, _ draw: (Int) -> NSBitmapImageRep) {
  let dir = frames.appendingPathComponent(name)
  try! FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
  for index in 0..<count {
    savePNG(draw(index), dir.appendingPathComponent(String(format: "%03d.png", index)).path)
  }
  let pattern = dir.appendingPathComponent("%03d.png").path
  let palette = dir.appendingPathComponent("palette.png")
  shell(["ffmpeg", "-y", "-framerate", "12", "-i", pattern, "-vf", "palettegen=max_colors=48:stats_mode=diff", "-update", "1", palette.path])
  shell(["ffmpeg", "-y", "-framerate", "12", "-i", pattern, "-i", palette.path, "-lavfi", "paletteuse=dither=bayer:bayer_scale=2", root.appendingPathComponent("\(name).gif").path])
}

render("mesa", 84, mesa)
render("ciclo", 60, ciclo)
try? FileManager.default.removeItem(at: frames)
print("pronto")
