import AppKit
import Foundation

let width = 960
let height = 540
let paper = color(0xF6F3EC)
let card = color(0xFBF9F5)
let ink = color(0x3C342C)
let muted = color(0x6F655C)
let line = color(0xDDD6CC)
let primary = color(0x7A4E38)
let accent = color(0xEFE6D8)
let white = color(0xFBF9F5)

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

func field(_ title: String, _ value: String, _ y: CGFloat, _ h: CGFloat) {
  text(title, rect(36, y, 200, 16), smallFont, muted)
  roundRect(rect(36, y + 20, 560, h), 8, card, line)
  text(value, rect(48, y + 28, 536, h - 16), bodyFont, ink)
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
    text("LEVERPEAK", rect(36, 28, 200, 16), smallFont, muted)
    text("Mesa da campanha", rect(36, 48, 520, 36), titleFont, ink)
    field("Nome do ciclo", "Lançamento de maio", 100, 40)
    field("Brief", brief.isEmpty ? "Para quem é, o que precisa acontecer." : brief, 168, 64)
    field("Voz", voice.isEmpty ? "Como a marca fala." : voice, 256, 44)
    for index in 0..<4 {
      let col = CGFloat(index % 2)
      let row = CGFloat(index / 2)
      let box = rect(36 + col * 288, 340 + row * 78, 276, 68)
      let on = index == lit
      roundRect(box, 8, on ? accent : card, on ? primary : line)
      text(actions[index].0, rect(box.minX + 14, 352 + row * 78, 248, 22), labelFont, ink)
      text(actions[index].1, rect(box.minX + 14, 376 + row * 78, 248, 36), smallFont, muted)
    }
    if asking {
      roundRect(rect(180, 150, 600, 240), 12, card, primary)
      text("Publicar esta peça?", rect(204, 174, 520, 32), titleFont, ink)
      text("A mesa só envia o playbook depois deste sim. O harness prepara a peça final e para.", rect(204, 220, 520, 64), bodyFont, muted)
      roundRect(rect(360, 320, 140, 40), 8, card, line)
      roundRect(rect(516, 320, 220, 40), 8, primary)
      text("Voltar", rect(360, 330, 140, 22), bodyFont, ink, .center)
      text("Enviar peça final", rect(516, 330, 220, 22), bodyFont, white, .center)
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
    text("LEVERPEAK", rect(36, 28, 200, 16), smallFont, muted)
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
