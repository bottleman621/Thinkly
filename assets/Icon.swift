import AppKit
let folder = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
for base in [16,32,128,256,512] {
    for scale in [1,2] {
        let size = base*scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:size,pixelsHigh:size,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:bitmap)
        let context = NSGraphicsContext.current!.cgContext
        let s = CGFloat(size)/1024
        context.scaleBy(x:s,y:s)
        let frame = NSBezierPath(roundedRect: NSRect(x:93,y:93,width:838,height:838),xRadius:191,yRadius:191)
        context.saveGState()
        context.setShadow(offset: CGSize(width:0,height:-15), blur:25, color:NSColor.black.withAlphaComponent(0.25).cgColor)
        NSColor.systemBlue.setFill()
        frame.fill()
        context.restoreGState()
        NSGradient(colors:[NSColor(srgbRed:0.34,green:0.8,blue:1,alpha:1),NSColor(srgbRed:0.12,green:0.39,blue:1,alpha:1),NSColor(srgbRed:0.16,green:0.11,blue:0.65,alpha:1)])!.draw(in:frame,angle:-74)
        NSColor.white.withAlphaComponent(0.42).setStroke()
        frame.lineWidth=7
        frame.stroke()
        context.translateBy(x:192,y:832); context.scaleBy(x:20,y:-20)
        NSColor.white.setStroke()
        let mark = NSBezierPath(ovalIn:NSRect(x:2.5,y:2.5,width:27,height:27))
        mark.move(to:NSPoint(x:4,y:10.2))
        mark.curve(to:NSPoint(x:25.2,y:7.1), controlPoint1:NSPoint(x:11,y:13.6), controlPoint2:NSPoint(x:20.8,y:11.2))
        mark.curve(to:NSPoint(x:8.3,y:26.6), controlPoint1:NSPoint(x:23.5,y:10.8), controlPoint2:NSPoint(x:15,y:18.4))
        mark.move(to:NSPoint(x:17.8,y:11.15))
        mark.curve(to:NSPoint(x:23.35,y:27.35),controlPoint1:NSPoint(x:17.1,y:16.35), controlPoint2:NSPoint(x:18.9,y:21.55))
        mark.lineWidth=2.65
        mark.lineJoinStyle = .round
        mark.lineCapStyle = .round
        mark.stroke()
        NSGraphicsContext.current = nil
        let name="icon_\(base)x\(base)" + (scale == 2 ? "@2x" : "") + ".png"
        try bitmap.representation(using:.png, properties:[:])!.write(to:folder.appendingPathComponent(name))
    }
}
