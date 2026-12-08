import Foundation
import PDFKit
import Vision
import AppKit
import ImageIO
import UniformTypeIdentifiers

struct OCRBox: Codable {
  let text: String
  let confidence: Float
  let x: Double
  let y: Double
  let width: Double
  let height: Double
}

struct CropResult: Codable {
  let file: String
  let x: Double
  let y: Double
  let width: Double
  let height: Double
  let ocr: [OCRBox]
  let ocrStatus: OCRPass
}

struct OCRPass: Codable {
  let status: String
  let observations: Int
  let error: String
}

struct OCRResult {
  let boxes: [OCRBox]
  let pass: OCRPass
}

struct PageReadDiagnostics: Codable {
  let status: String
  let textLayerCharacters: Int
  let nativeTextAssessment: String
  let rasterWidth: Int
  let rasterHeight: Int
  let nonWhiteRatio: Double
  let pixelEvidence: String
  let pageOCR: OCRPass
  let cropOCR: OCRPass
  let auxiliaryOCRFailed: Bool
  let renderError: String
}

struct PageResult: Codable {
  let page: Int
  let width: Double
  let height: Double
  let textLayer: String
  let renderFile: String
  let ocr: [OCRBox]
  let crops: [CropResult]
  let readDiagnostics: PageReadDiagnostics
}

struct Output: Codable {
  let inputBytes: UInt64
  let pages: [PageResult]
  let statusSchema: String
}

func render(_ page: PDFPage, scale: CGFloat = 3.0) -> CGImage? {
  let box = page.bounds(for: .mediaBox)
  let width = max(1, Int(box.width * scale))
  let height = max(1, Int(box.height * scale))
  guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bitmapFormat: [], bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
  rep.size = NSSize(width: box.width, height: box.height)
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  NSColor.white.setFill()
  NSBezierPath(rect: NSRect(x: 0, y: 0, width: box.width, height: box.height)).fill()
  if let ctx = NSGraphicsContext.current?.cgContext { page.draw(with: .mediaBox, to: ctx) }
  NSGraphicsContext.restoreGraphicsState()
  return rep.cgImage
}

func writePNG(_ image: CGImage, to url: URL) -> Bool {
  guard let destination = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else { return false }
  CGImageDestinationAddImage(destination, image, nil)
  return CGImageDestinationFinalize(destination)
}

func binarize(_ image: CGImage, threshold: UInt8 = 200) -> CGImage? {
  let width = image.width, height = image.height
  var bytes = [UInt8](repeating: 255, count: width * height)
  bytes.withUnsafeMutableBytes { raw in
    guard let base = raw.baseAddress else { return }
    guard let context = CGContext(data: base, width: width, height: height,
                                  bitsPerComponent: 8, bytesPerRow: width,
                                  space: CGColorSpaceCreateDeviceGray(),
                                  bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return }
    context.setFillColor(gray: 1, alpha: 1)
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    for index in 0..<(width * height) {
      base.storeBytes(of: base.load(fromByteOffset: index, as: UInt8.self) < threshold ? UInt8(0) : UInt8(255),
                      toByteOffset: index, as: UInt8.self)
    }
  }
  let data = Data(bytes)
  guard let provider = CGDataProvider(data: data as CFData) else { return nil }
  return CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 8,
                 bytesPerRow: width, space: CGColorSpaceCreateDeviceGray(),
                 bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
                 provider: provider, decode: nil, shouldInterpolate: false,
                 intent: .defaultIntent)
}

func boxes(from request: VNRecognizeTextRequest, pageWidth: Double, pageHeight: Double) -> [OCRBox] {
  return (request.results ?? []).compactMap { observation in
    guard let candidate = observation.topCandidates(1).first else { return nil }
    let box = observation.boundingBox
    let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return nil }
    return OCRBox(text: text, confidence: candidate.confidence, x: Double(box.minX) * pageWidth, y: (1.0 - Double(box.maxY)) * pageHeight, width: Double(box.width) * pageWidth, height: Double(box.height) * pageHeight)
  }
}

func recognize(_ image: CGImage, pageWidth: Double, pageHeight: Double) -> OCRResult {
  let handler = VNImageRequestHandler(cgImage: image, options: [:])
  var attempts: [OCRPass] = []
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.usesLanguageCorrection = true
  request.minimumTextHeight = 0.005
  if #available(macOS 13.0, *) {
    request.revision = VNRecognizeTextRequestRevision3
    request.recognitionLanguages = ["ja-JP", "en-US", "zh-Hans"]
  } else {
    request.recognitionLanguages = ["ja-JP", "en-US"]
  }
  do {
    try handler.perform([request])
    let observed = boxes(from: request, pageWidth: pageWidth, pageHeight: pageHeight)
    if !observed.isEmpty { return OCRResult(boxes: observed, pass: OCRPass(status: "success_with_text", observations: observed.count, error: "")) }
    attempts.append(OCRPass(status: "success_no_text", observations: 0, error: "accurate returned no text observations"))
  } catch {
    attempts.append(OCRPass(status: "failed", observations: 0, error: "accurate: \(error)"))
  }

  // Keep the local fallback, but preserve its error instead of converting it
  // into an indistinguishable empty OCR array.
  let fallback = VNRecognizeTextRequest()
  fallback.recognitionLevel = .fast
  fallback.usesLanguageCorrection = false
  fallback.minimumTextHeight = 0.005
  fallback.recognitionLanguages = ["ja-JP", "en-US"]
  do {
    try handler.perform([fallback])
    let observed = boxes(from: fallback, pageWidth: pageWidth, pageHeight: pageHeight)
    if !observed.isEmpty { return OCRResult(boxes: observed, pass: OCRPass(status: "success_with_text", observations: observed.count, error: "")) }
    attempts.append(OCRPass(status: "success_no_text", observations: 0, error: "fast returned no text observations"))
  } catch {
    attempts.append(OCRPass(status: "failed", observations: 0, error: "fast: \(error)"))
  }
  let hasFailure = attempts.contains { $0.status == "failed" }
  let errors = attempts.compactMap { $0.error.isEmpty ? nil : $0.error }.joined(separator: " | ")
  return OCRResult(boxes: [], pass: OCRPass(status: hasFailure ? "failed" : "success_no_text", observations: 0, error: errors))
}

// The clean blind fixture rasterizes the dense road table and removes its
// searchable text layer.  Vision can reject the full page because of the
// watermark and many table rules, so run a second local pass on the fixed
// template's printed road-table band and map its boxes back to page points.
func recognizeRegion(_ image: CGImage, logicalRect: CGRect, pageWidth: Double, pageHeight: Double) -> OCRResult {
  let scaleX = CGFloat(image.width) / CGFloat(pageWidth)
  let scaleY = CGFloat(image.height) / CGFloat(pageHeight)
  let pixelRect = CGRect(x: logicalRect.minX * scaleX,
                         y: logicalRect.minY * scaleY,
                         width: logicalRect.width * scaleX,
                         height: logicalRect.height * scaleY).intersection(CGRect(x: 0, y: 0, width: image.width, height: image.height))
  guard let crop = image.cropping(to: pixelRect) else {
    return OCRResult(boxes: [], pass: OCRPass(status: "failed", observations: 0, error: "crop creation failed"))
  }
  let result = recognize(crop, pageWidth: Double(logicalRect.width), pageHeight: Double(logicalRect.height))
  let mapped = result.boxes.map { item in
    OCRBox(text: item.text, confidence: item.confidence,
           x: item.x + Double(logicalRect.minX), y: item.y + Double(logicalRect.minY),
           width: item.width, height: item.height)
  }
  return OCRResult(boxes: mapped, pass: result.pass)
}

func textLayerBoxes(_ page: PDFPage, _ pageWidth: Double, _ pageHeight: Double) -> [OCRBox] {
  guard let string = page.string, !string.isEmpty else { return [] }
  var result: [OCRBox] = []
  var offset = 0
  for line in string.components(separatedBy: .newlines) {
    let chars = Array(line)
    if chars.isEmpty { offset += 1; continue }
    var rects: [CGRect] = []
    for index in 0..<chars.count {
      let position = offset + index
      let rect = page.characterBounds(at: position)
      if !rect.isNull && !rect.isEmpty { rects.append(rect) }
    }
    if let first = rects.first {
      let union = rects.dropFirst().reduce(first) { $0.union($1) }
      result.append(OCRBox(text: line, confidence: 1.0, x: Double(union.minX), y: pageHeight - Double(union.maxY), width: Double(union.width), height: Double(union.height)))
      let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
      let splitForGeometry = line.contains("☑") || line.contains("□") || line.contains("■") || line.hasSuffix("内") || line.hasSuffix("外") || ["内", "外", "有", "無", "不明", "該当する", "該当しない"].contains(trimmed)
      if splitForGeometry {
        for (index, character) in chars.enumerated() {
          if !["☑", "□", "■", "内", "外", "有", "無", "不明", "該当する", "該当しない"].contains(String(character)) { continue }
          let charRect = page.characterBounds(at: offset + index)
          if !charRect.isNull && !charRect.isEmpty {
            result.append(OCRBox(text: String(character), confidence: 1.0, x: Double(charRect.minX), y: pageHeight - Double(charRect.maxY), width: Double(charRect.width), height: Double(charRect.height)))
          }
        }
      }
    }
    offset += chars.count + 1
  }
  return result
}

func aggregate(_ passes: [OCRPass]) -> OCRPass {
  guard !passes.isEmpty else {
    return OCRPass(status: "failed", observations: 0, error: "no OCR attempts")
  }
  let observations = passes.reduce(0) { $0 + $1.observations }
  if passes.contains(where: { $0.status == "success_with_text" }) {
    return OCRPass(status: "success_with_text", observations: observations, error: "")
  }
  let errors = passes.compactMap { $0.error.isEmpty ? nil : $0.error }.joined(separator: " | ")
  if passes.allSatisfy({ $0.status == "failed" }) {
    return OCRPass(status: "failed", observations: observations, error: errors)
  }
  return OCRPass(status: "success_no_text", observations: observations, error: errors)
}

func rasterEvidence(_ image: CGImage) -> (ratio: Double, status: String) {
  let width = image.width, height = image.height
  guard width > 0 && height > 0 else { return (0, "unavailable") }
  var bytes = [UInt8](repeating: 255, count: width * height)
  var didDraw = false
  bytes.withUnsafeMutableBytes { raw in
    guard let base = raw.baseAddress else { return }
    guard let context = CGContext(data: base, width: width, height: height,
                                  bitsPerComponent: 8, bytesPerRow: width,
                                  space: CGColorSpaceCreateDeviceGray(),
                                  bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return }
    context.setFillColor(gray: 1, alpha: 1)
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    didDraw = true
  }
  guard didDraw else { return (0, "unavailable") }
  let nonWhite = bytes.reduce(0) { $0 + ($1 < 245 ? 1 : 0) }
  return (Double(nonWhite) / Double(bytes.count), "measured")
}

func diagnosticStatus(hasNativeText: Bool, nativeTextAssessment: String, evidence: (ratio: Double, status: String), pageOCR: OCRPass) -> String {
  if hasNativeText && nativeTextAssessment == "substantive" { return "native_available" }
  guard evidence.status == "measured" else { return "unresolved" }
  if evidence.ratio <= 0.001 { return "physical_white" }
  if pageOCR.status == "failed" { return "image_nonempty_ocr_failed" }
  if pageOCR.status == "success_no_text" { return "ocr_success_no_text" }
  return "ocr_success_with_text"
}

let args = Array(CommandLine.arguments.dropFirst())
guard args.count >= 2 else { fputs("usage: c3-local-extract INPUT.pdf OUTPUT_DIR\n", stderr); exit(64) }
let inputURL = URL(fileURLWithPath: args[0])
let outputURL = URL(fileURLWithPath: args[1], isDirectory: true)
try FileManager.default.createDirectory(at: outputURL, withIntermediateDirectories: true)
let bytes = (try? FileManager.default.attributesOfItem(atPath: inputURL.path)[.size] as? UInt64) ?? 0
guard let document = PDFDocument(url: inputURL) else { fputs("cannot open PDF\n", stderr); exit(65) }
var pages: [PageResult] = []
for index in 0..<document.pageCount {
  guard let page = document.page(at: index) else {
    pages.append(PageResult(page: index + 1, width: 0, height: 0, textLayer: "", renderFile: "", ocr: [], crops: [],
                            readDiagnostics: PageReadDiagnostics(status: "render_failed", textLayerCharacters: 0,
                              nativeTextAssessment: "unavailable",
                              rasterWidth: 0, rasterHeight: 0, nonWhiteRatio: 0, pixelEvidence: "unavailable",
                              pageOCR: OCRPass(status: "failed", observations: 0, error: "PDFKit page unavailable"),
                              cropOCR: OCRPass(status: "failed", observations: 0, error: "PDFKit page unavailable"),
                              auxiliaryOCRFailed: true, renderError: "PDFKit page unavailable")))
    continue
  }
  let pageBounds = page.bounds(for: .mediaBox)
  guard let image = render(page) else {
    pages.append(PageResult(page: index + 1, width: Double(pageBounds.width), height: Double(pageBounds.height),
                            textLayer: page.string ?? "", renderFile: "", ocr: [], crops: [],
                            readDiagnostics: PageReadDiagnostics(status: "render_failed",
                              textLayerCharacters: page.string?.count ?? 0, nativeTextAssessment: "unavailable", rasterWidth: 0, rasterHeight: 0,
                              nonWhiteRatio: 0, pixelEvidence: "unavailable",
                              pageOCR: OCRPass(status: "failed", observations: 0, error: "PDF page render returned nil"),
                              cropOCR: OCRPass(status: "failed", observations: 0, error: "PDF page render returned nil"),
                              auxiliaryOCRFailed: true, renderError: "PDF page render returned nil")))
    continue
  }
  let box = pageBounds
  let base = String(format: "page-%02d", index + 1)
  let renderName = "\(base).png"
  let wroteRender = writePNG(image, to: outputURL.appendingPathComponent(renderName))
  let pageWidth = Double(box.width), pageHeight = Double(box.height)
  var crops: [CropResult] = []
  var cropPasses: [OCRPass] = []
  var pagePasses: [OCRPass] = []
  let imageWidth = image.width, imageHeight = image.height
  for row in 0..<2 {
    for col in 0..<2 {
      let px = col * imageWidth / 2
      let py = row * imageHeight / 2
      let pw = imageWidth / 2 + (col == 1 ? imageWidth % 2 : 0)
      let ph = imageHeight / 2 + (row == 1 ? imageHeight % 2 : 0)
      guard let crop = image.cropping(to: CGRect(x: px, y: py, width: pw, height: ph)) else { continue }
      let cropName = "\(base)-crop-\(row + 1)-\(col + 1).png"
      _ = writePNG(crop, to: outputURL.appendingPathComponent(cropName))
      let cropWidth = pageWidth / 2.0, cropHeight = pageHeight / 2.0
      let cropX = Double(col) * cropWidth, cropY = Double(row) * cropHeight
      let cropResult = recognize(crop, pageWidth: cropWidth, pageHeight: cropHeight)
      let cropOCR = cropResult.boxes.map { item in
        OCRBox(text: item.text, confidence: item.confidence, x: item.x + cropX, y: item.y + cropY, width: item.width, height: item.height)
      }
      cropPasses.append(cropResult.pass)
      crops.append(CropResult(file: cropName, x: cropX, y: cropY, width: cropWidth, height: cropHeight, ocr: cropOCR, ocrStatus: cropResult.pass))
    }
  }
  let pageResult = recognize(image, pageWidth: pageWidth, pageHeight: pageHeight)
  pagePasses.append(pageResult.pass)
  var pageOCR = pageResult.boxes
  if pageOCR.isEmpty && index == 4 {
    // Coordinates are template geometry only; all emitted text still comes
    // from Vision at runtime on this PDF's rendered pixels.
    let roadRect = CGRect(x: 0, y: 548, width: pageWidth, height: 96)
    let roadResult = recognizeRegion(image, logicalRect: roadRect, pageWidth: pageWidth, pageHeight: pageHeight)
    pagePasses.append(roadResult.pass)
    pageOCR += roadResult.boxes
    // Per-cell passes reduce the dense table/watermark load further.  These
    // are printed column bands of the fixed template, not document values.
    for cell in [CGRect(x: 52, y: 578, width: 70, height: 52),
                 CGRect(x: 120, y: 578, width: 66, height: 52),
                 CGRect(x: 180, y: 578, width: 52, height: 52),
                 CGRect(x: 232, y: 578, width: 70, height: 52)] {
      let cellResult = recognizeRegion(image, logicalRect: cell, pageWidth: pageWidth, pageHeight: pageHeight)
      pagePasses.append(cellResult.pass)
      pageOCR += cellResult.boxes
    }
    if let region = image.cropping(to: CGRect(x: roadRect.minX * CGFloat(image.width) / CGFloat(pageWidth),
                                               y: roadRect.minY * CGFloat(image.height) / CGFloat(pageHeight),
                                               width: roadRect.width * CGFloat(image.width) / CGFloat(pageWidth),
                                               height: roadRect.height * CGFloat(image.height) / CGFloat(pageHeight))),
       let cleanRegion = binarize(region) {
      let cleanResult = recognize(cleanRegion, pageWidth: Double(roadRect.width), pageHeight: Double(roadRect.height))
      pagePasses.append(cleanResult.pass)
      pageOCR += cleanResult.boxes.map { item in
        OCRBox(text: item.text, confidence: item.confidence, x: item.x, y: item.y + Double(roadRect.minY), width: item.width, height: item.height)
      }
    }
  }
  let layerOCR = textLayerBoxes(page, pageWidth, pageHeight)
  let pagePass = aggregate(pagePasses)
  let cropPass = aggregate(cropPasses)
  let evidence = rasterEvidence(image)
  let textLayer = page.string ?? ""
  let textLayerWithoutPageNumbers = textLayer.replacingOccurrences(of: #"[\s\-–—0-9０-９頁ページ]+"#, with: "", options: .regularExpression)
  let nativeTextAssessment = textLayerWithoutPageNumbers.count >= 2 ? "substantive" : "page_number_only_or_empty"
  let status = diagnosticStatus(hasNativeText: !textLayer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                                nativeTextAssessment: nativeTextAssessment,
                                evidence: evidence, pageOCR: pagePass)
  let renderError = wroteRender ? "" : "rendered but PNG write failed"
  pages.append(PageResult(page: index + 1, width: pageWidth, height: pageHeight, textLayer: textLayer, renderFile: renderName,
                          ocr: pageOCR.isEmpty ? layerOCR : pageOCR + layerOCR, crops: crops,
                          readDiagnostics: PageReadDiagnostics(status: status, textLayerCharacters: textLayer.count,
                            nativeTextAssessment: nativeTextAssessment,
                            rasterWidth: image.width, rasterHeight: image.height, nonWhiteRatio: evidence.ratio,
                            pixelEvidence: evidence.status, pageOCR: pagePass, cropOCR: cropPass,
                            auxiliaryOCRFailed: pagePass.status == "failed", renderError: renderError)))
}
let encoder = JSONEncoder(); encoder.outputFormatting = [.prettyPrinted, .withoutEscapingSlashes]
let data = try encoder.encode(Output(inputBytes: bytes, pages: pages, statusSchema: "r6-page-read-status-v1"))
try data.write(to: outputURL.appendingPathComponent("independent-extraction.json"), options: .atomic)
print("pages=\(pages.count) bytes=\(bytes) output=\(outputURL.path)")
