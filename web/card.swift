// Regenerate on macOS from the project root with swift web/card.swift
import AppKit
let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:1200,pixelsHigh:630,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:bitmap)!
func color(_ n:Int) -> NSColor {
    NSColor(srgbRed:CGFloat(n>>16)/255,green:CGFloat(n>>8&255)/255,blue:CGFloat(n&255)/255,alpha:1)
}
let ink=color(0x222620), paper=color(0xf6f3e9), red=color(0xbd4127), coral=color(0xff6745)
func box(_ x:Int,_ y:Int,_ w:Int,_ h:Int,_ tint:NSColor) {
    tint.setFill()
    NSRect(x:x,y:630-y-h,width:w,height:h).fill()
}
func label(_ text:String,_ font:String,_ size:CGFloat,_ x:Int,_ y:Int,_ tint:NSColor,_ kern:CGFloat=0) {
    let attrs:[NSAttributedString.Key:Any] = [.font:NSFont(name:font,size:size) ?? NSFont.systemFont(ofSize:size), .foregroundColor:tint, .kern:kern]
    (text as NSString).draw(at:NSPoint(x:x,y:630-y),withAttributes:attrs)
}
box(0,0,1200,630,paper)
box(70,62,16,16,red)
label("LIVE   /   BOBBBY.ONLINE","Menlo",21,103,84,ink,2)
label("Sonnets","Georgia",155,60,278,ink,-5)
label("for","Georgia-Italic",119,79,402,red,-5)
label("Tetris","Georgia",155,247,409,ink,-5)
box(70,448,600,2,ink)
label("誰忘夢。","Songti-TC-Regular",46,68,522,red,4)
label("Who forgets their dreams?","Georgia-Italic",38,68,573,ink,-1)
box(740,0,460,630,ink)
for x in 0..<10 {
    for y in 0..<15 {
        let px=756+x*43, py=y*43-6
        let height=[4,3,3,2,1,2,2,4,4,5][x]
        let falling=(y==4 && (3...5).contains(x)) || (y==5 && x==4)
        let ghost=(y==12 && (3...5).contains(x)) || (y==13 && x==4)
        box(px,py,40,40,falling ? coral : ghost ? coral : y>=15-height ? color(0xeee7cf) : color(0x2d312b))
        if ghost { box(px+2,py+2,36,36,ink) }
    }
}
try bitmap.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:"web/sonnets.png"))
