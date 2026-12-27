import Foundation
import Vision
import PDFKit

// Read one frame or document over stdin. Never write captured data to disk.
let data = FileHandle.standardInput.readDataToEndOfFile()
if CommandLine.arguments.last == "pdf" {
    guard let doc = PDFDocument(data: data), !doc.isLocked else { exit(1) }
    var output = ""
    let limit = 200
    for index in 0..<min(doc.pageCount, limit) {
        if let text = doc.page(at: index)?.string {
            output += text + "\n"
            if output.count > 40_000 { break }
        }
    }
    // A scan without any text must still come back empty.
    if doc.pageCount > limit, output.contains(where: { !$0.isWhitespace }) {
        output += "[Only the first \(limit) pages were read]"
    }
    print(String(output.prefix(40_000)))
} else {
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = true
    req.automaticallyDetectsLanguage = true
    do {
        try VNImageRequestHandler(data: data, options: [:]).perform([req])
        let observations = (req.results ?? []).filter { $0.boundingBox.midY < 0.55 }
        for item in observations.sorted(by: { $0.boundingBox.midY > $1.boundingBox.midY }) {
            if let candidate = item.topCandidates(1).first, candidate.confidence >= 0.35 {
                print(candidate.string)
            }
        }
    } catch { exit(2) }
}
