# View only. This module never confirms exit, cancels a task, changes ownership or writes task records.
if (-not ('PackerViews.RoundButton' -as [type])) {
Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing,Accessibility -TypeDefinition (@'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using System.Runtime.InteropServices;
namespace PackerViews {
  public class BufferedForm:Form {
    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr h,int a,ref int v,int s);
    public Color CaptionText {get;set;}
    public BufferedForm(){DoubleBuffered=true;ResizeRedraw=true;CaptionText=Color.Empty;}
    public void FitWorkingArea(Size logical){
      float scale;using(Graphics g=CreateGraphics())scale=g.DpiX/96f;
      Rectangle area=Screen.FromControl(this).WorkingArea;int chromeWidth=Width-ClientSize.Width,chromeHeight=Height-ClientSize.Height;
      ClientSize=new Size(Math.Max(1,Math.Min((int)Math.Round(logical.Width*scale),area.Width-chromeWidth-24)),Math.Max(1,Math.Min((int)Math.Round(logical.Height*scale),area.Height-chromeHeight-24)));
      Location=new Point(area.Left+Math.Max(0,(area.Width-Width)/2),area.Top+Math.Max(0,(area.Height-Height)/2));
    }
    public void SetDarkChrome(bool dark){
      if(!IsHandleCreated||SystemInformation.HighContrast)return;
      try{int value=dark?1:0;if(DwmSetWindowAttribute(Handle,20,ref value,4)!=0)DwmSetWindowAttribute(Handle,19,ref value,4);}catch{}
      try{int border=ColorTranslator.ToWin32(BackColor);DwmSetWindowAttribute(Handle,34,ref border,4);}catch{}
      try{int caption=ColorTranslator.ToWin32(BackColor);DwmSetWindowAttribute(Handle,35,ref caption,4);int text=ColorTranslator.ToWin32(CaptionText==Color.Empty?(dark?Color.White:Color.Black):CaptionText);DwmSetWindowAttribute(Handle,36,ref text,4);}catch{}
    }
    protected override void OnHandleCreated(EventArgs e){base.OnHandleCreated(e);try{if(!SystemInformation.HighContrast){int round=2;DwmSetWindowAttribute(Handle,33,ref round,4);SetDarkChrome(BackColor.GetBrightness()<.4f);}}catch{}}
    protected override void OnResize(EventArgs e){
      base.OnResize(e);
      // Repaint every child when returning to a normal window; minimized
      // windows have no client area and must never receive layout work.
      if(IsHandleCreated&&Visible&&WindowState==FormWindowState.Normal)Invalidate(true);
    }
    protected override void OnVisibleChanged(EventArgs e){
      base.OnVisibleChanged(e);
      if(IsHandleCreated&&Visible&&WindowState==FormWindowState.Normal)Invalidate(true);
    }
  }
  public class BufferedPanel:Panel { public BufferedPanel(){DoubleBuffered=true;ResizeRedraw=true;} }
  public class BufferedTableLayoutPanel:TableLayoutPanel { public BufferedTableLayoutPanel(){DoubleBuffered=true;ResizeRedraw=true;} }
  public static class DrawingTools {
    public static Color Blend(Color a,Color b,float amount){return Color.FromArgb((int)(a.R+(b.R-a.R)*amount),(int)(a.G+(b.G-a.G)*amount),(int)(a.B+(b.B-a.B)*amount));}
    public static GraphicsPath Round(RectangleF r,float radius) {
      GraphicsPath p=new GraphicsPath();float d=Math.Min(radius*2,Math.Min(r.Width,r.Height));
      if(d<1){p.AddRectangle(r);return p;}
      p.AddArc(r.Left,r.Top,d,d,180,90);p.AddArc(r.Right-d,r.Top,d,d,270,90);
      p.AddArc(r.Right-d,r.Bottom-d,d,d,0,90);p.AddArc(r.Left,r.Bottom-d,d,d,90,90);p.CloseFigure();return p;
    }
  }
  public class RoundSurface:Panel {
    public Color BorderColor {get;set;}
    public float Radius {get;set;}
    public RoundSurface(){DoubleBuffered=true;ResizeRedraw=true;BorderColor=Color.Gainsboro;Radius=10;}
    protected override void OnPaintBackground(PaintEventArgs e){
      e.Graphics.Clear(Parent==null?SystemColors.Window:Parent.BackColor);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
      if(Width<2||Height<2)return;
      using(GraphicsPath p=DrawingTools.Round(new RectangleF(.5f,.5f,Width-1,Height-1),Radius)){
        using(Brush b=new SolidBrush(BackColor))e.Graphics.FillPath(b,p);
        if(!BorderColor.IsEmpty&&BorderColor!=BackColor)using(Pen pen=new Pen(BorderColor))e.Graphics.DrawPath(pen,p);
      }
    }
  }
  public class RoundButton:Button {
    private bool pressed;
    private LocalMotion hoverMotion;
    public bool ReducedMotion {get{return hoverMotion.ReducedMotion;}set{hoverMotion.ReducedMotion=value;}}
    private string measuredText;private Font measuredFont;private int measuredWidth=-1,measuredDpi;private Size measuredSize;
    public bool Primary {get;set;} public Color Accent {get;set;} public Color OnAccent {get;set;}
    public Color LineColor {get;set;} public bool Quiet {get;set;} public bool LeftAligned {get;set;}
    public Color Surface {get;set;} public Color HoverFill {get;set;} public Color PressedFill {get;set;}
    public Color DisabledFill {get;set;} public Color DisabledText {get;set;} public Color DisabledLine {get;set;} public Color FocusColor {get;set;}
    public RoundButton(){hoverMotion=new LocalMotion(this);FlatStyle=FlatStyle.Flat;FlatAppearance.BorderSize=0;DoubleBuffered=true;ResizeRedraw=true;AutoSize=true;Accent=Color.RoyalBlue;OnAccent=Color.White;LineColor=Color.Gainsboro;Padding=new Padding(12,8,12,8);Surface=Color.Empty;HoverFill=Color.Empty;PressedFill=Color.Empty;DisabledFill=Color.Empty;DisabledText=Color.Empty;DisabledLine=Color.Empty;FocusColor=Color.Empty;TextAlign=ContentAlignment.MiddleCenter;}
    protected override void OnMouseEnter(EventArgs e){hoverMotion.To(1,130);base.OnMouseEnter(e);}
    protected override void OnMouseLeave(EventArgs e){pressed=false;hoverMotion.To(0,130);base.OnMouseLeave(e);}
    protected override void OnMouseDown(MouseEventArgs e){pressed=true;Invalidate();base.OnMouseDown(e);}
    protected override void OnMouseUp(MouseEventArgs e){pressed=false;Invalidate();base.OnMouseUp(e);}
    protected override void OnGotFocus(EventArgs e){base.OnGotFocus(e);Invalidate();}
    protected override void OnLostFocus(EventArgs e){pressed=false;base.OnLostFocus(e);Invalidate();}
    protected override void OnKeyDown(KeyEventArgs e){if(e.KeyCode==Keys.Space){pressed=true;Invalidate();}base.OnKeyDown(e);}
    protected override void OnKeyUp(KeyEventArgs e){pressed=false;Invalidate();base.OnKeyUp(e);}
    protected override void OnEnabledChanged(EventArgs e){pressed=false;if(hoverMotion!=null)hoverMotion.To(0,0);base.OnEnabledChanged(e);}
    protected override void Dispose(bool disposing){if(disposing&&hoverMotion!=null)hoverMotion.Dispose();base.Dispose(disposing);}
    public override Size GetPreferredSize(Size proposed){
      int max=MaximumSize.Width>0?MaximumSize.Width:1600;
      if(measuredWidth==max&&measuredDpi==DeviceDpi&&measuredText==Text&&Object.ReferenceEquals(measuredFont,Font))return measuredSize;
      Size text;int padH=28;Size available=new Size(Math.Max(30,max-padH),Int32.MaxValue);TextFormatFlags flags=TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix;
      if(IsHandleCreated){using(Graphics g=CreateGraphics())text=TextRenderer.MeasureText(g,Text,Font,available,flags);}else text=TextRenderer.MeasureText(Text,Font,available,flags);
      measuredWidth=max;measuredDpi=DeviceDpi;measuredText=Text;measuredFont=Font;measuredSize=new Size(Math.Min(max,text.Width+padH),Math.Max(38,text.Height+18));return measuredSize;
    }
    protected override void OnPaint(PaintEventArgs e){
      e.Graphics.Clear(Parent==null?BackColor:Parent.BackColor);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
      Color parent=Parent==null?BackColor:Parent.BackColor;
      Color fill=Primary?Accent:(Quiet?parent:(Surface!=Color.Empty?Surface:BackColor)),fg=Primary?OnAccent:ForeColor,line=Primary?Accent:(Quiet?parent:LineColor);
      if(!Enabled){fill=DisabledFill!=Color.Empty?DisabledFill:parent;fg=DisabledText!=Color.Empty?DisabledText:SystemColors.GrayText;line=DisabledLine!=Color.Empty?DisabledLine:line;}
      else if(pressed){fill=PressedFill!=Color.Empty?PressedFill:DrawingTools.Blend(fill,Primary?OnAccent:ForeColor,.16f);}
      else if(!Quiet&&hoverMotion.Value>0){Color over=HoverFill!=Color.Empty?HoverFill:DrawingTools.Blend(fill,Primary?OnAccent:ForeColor,.07f);fill=DrawingTools.Blend(fill,over,hoverMotion.Value);}
      if(!Quiet||Primary){
        using(GraphicsPath p=DrawingTools.Round(new RectangleF(.5f,.5f,Math.Max(1,Width-1),Math.Max(1,Height-1)),8)){
          using(Brush b=new SolidBrush(fill))e.Graphics.FillPath(b,p);
          if(!Quiet&&!Primary)using(Pen pen=new Pen(line))e.Graphics.DrawPath(pen,p);
        }
      }
      Rectangle textRect=LeftAligned?new Rectangle(4,4,Math.Max(1,Width-8),Math.Max(1,Height-8)):new Rectangle(10,5,Math.Max(1,Width-20),Math.Max(1,Height-10));
      TextRenderer.DrawText(e.Graphics,Text,Font,textRect,fg,(LeftAligned?TextFormatFlags.Left:TextFormatFlags.HorizontalCenter)|TextFormatFlags.VerticalCenter|TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix);
      if(Focused&&ShowFocusCues){
        Color ring=FocusColor!=Color.Empty?FocusColor:fg;
        using(GraphicsPath fp=DrawingTools.Round(new RectangleF(2.5f,2.5f,Math.Max(1,Width-5),Math.Max(1,Height-5)),6))using(Pen pen=new Pen(ring,1.6f))e.Graphics.DrawPath(pen,fp);
      }
    }
  }
  public class WizardSteps:Control {
    private int active=-1;private bool complete;private LocalMotion stateMotion;private Timer pulse;
    public bool ReducedMotion {get{return stateMotion.ReducedMotion;}set{stateMotion.ReducedMotion=value;}}
    public int Active {get{return active;}set{if(active==value)return;active=value;if(stateMotion!=null){stateMotion.Snap(0);stateMotion.To(1,220);}Sync();Invalidate();}}
    public bool Complete {get{return complete;}set{if(complete==value)return;complete=value;Sync();Invalidate();}}
    public bool FailureKnown {get;set;} public bool PulseActive {get;set;}
    public Color Accent {get;set;} public Color Muted {get;set;} public Color LineColor {get;set;} public Color TextColor {get;set;}
    public Color DotBack {get;set;} public Color ErrorColor {get;set;} public Color OnAccent {get;set;}
    private string[] names={"退出 DSH","环境检查","复制文件","完整性校验","完成"};
    public WizardSteps(){stateMotion=new LocalMotion(this);stateMotion.Snap(1);DoubleBuffered=true;ResizeRedraw=true;TabStop=false;Active=-1;Height=62;AccessibleRole=AccessibleRole.Grouping;OnAccent=Color.White;PulseActive=true;pulse=new Timer{Interval=50};pulse.Tick+=delegate{if(Active>=0&&!Complete&&PulseActive&&UiRender.Live(this))Invalidate();else pulse.Stop();};}
    private Form hookedForm;
    private void Sync(){if(pulse==null)return;if(active>=0&&!complete&&PulseActive&&LocalMotion.Allowed&&UiRender.Live(this)){if(!pulse.Enabled)pulse.Start();}else pulse.Stop();}
    private void FormStateChanged(object sender,EventArgs e){Sync();}
    protected override void OnHandleCreated(EventArgs e){
      base.OnHandleCreated(e);
      Form form=FindForm();
      if(!object.ReferenceEquals(form,hookedForm)){
        if(hookedForm!=null){hookedForm.Resize-=FormStateChanged;hookedForm.VisibleChanged-=FormStateChanged;}
        hookedForm=form;
        if(hookedForm!=null){hookedForm.Resize+=FormStateChanged;hookedForm.VisibleChanged+=FormStateChanged;}
      }
      Sync();
    }
    protected override void OnVisibleChanged(EventArgs e){base.OnVisibleChanged(e);Sync();}
    protected override void OnHandleDestroyed(EventArgs e){
      if(pulse!=null)pulse.Stop();if(stateMotion!=null)stateMotion.Snap(1);
      if(hookedForm!=null){hookedForm.Resize-=FormStateChanged;hookedForm.VisibleChanged-=FormStateChanged;hookedForm=null;}
      base.OnHandleDestroyed(e);
    }
    protected override void OnPaint(PaintEventArgs e){
      base.OnPaint(e);Graphics g=e.Graphics;g.Clear(BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;
      float cell=ClientSize.Width/5f,d=Math.Max(24,Font.Height*1.9f);if(d>30)d=28f;float cy=d/2+4;
      for(int i=0;i<5;i++){
        float x=cell*(i+.5f);bool done=Complete||(Active>=0&&i<Active),act=i==Active;
        if(act){
          float pulseT=LocalMotion.Allowed?(float)((Math.Sin(Environment.TickCount*0.004)+1)/2):0;
          int haloAlpha=(int)(45*(0.55f+0.45f*pulseT)*stateMotion.Value);
          if(haloAlpha>0)using(Brush halo=new SolidBrush(Color.FromArgb(haloAlpha,Accent)))g.FillEllipse(halo,x-d/2-5,cy-d/2-5,d+10,d+10);
        }
        Color color=act&&FailureKnown?ErrorColor:(act||done)?Accent:Muted;
        using(Brush b=new SolidBrush(act||done?Accent:DotBack))g.FillEllipse(b,x-d/2,cy-d/2,d,d);
        if(done){using(Pen p=new Pen(OnAccent,1.8f))g.DrawLines(p,new PointF[]{new PointF(x-5,cy),new PointF(x-1,cy+4),new PointF(x+6,cy-4)});}
        else TextRenderer.DrawText(g,act&&FailureKnown?"!":(i+1).ToString(),Font,new Rectangle((int)(x-d/2),(int)(cy-d/2),(int)d,(int)d),act||done?OnAccent:color,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
        TextRenderer.DrawText(g,names[i],Font,new Rectangle((int)(cell*i),(int)(cy+d/2+7),(int)cell,Math.Max(1,Height-(int)(cy+d/2+7))),color,TextFormatFlags.HorizontalCenter|TextFormatFlags.Top|TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix);
      }
    }
    protected override void Dispose(bool disposing){if(disposing){if(stateMotion!=null)stateMotion.Dispose();if(pulse!=null)pulse.Dispose();}base.Dispose(disposing);}
  }
  public class StagePanel:Control {
    private LocalMotion motion;private Timer marquee;private System.Diagnostics.Stopwatch clock=System.Diagnostics.Stopwatch.StartNew();
    private string title="",desc="",countText="",countUnit="",secondary="",integrity="",instruction="",symbol="↗";
    private string mv1="—",mc1="备份大小",mv2="—",mc2="文件数量",mv3="—",mc3="会话";
    private bool hasBar,hasCount,hasMetrics,hasIntegrity,success,errorStyle,instructionIsError;
    private string stateKey="";
    public Color TextColor{get;set;} public Color MutedColor{get;set;} public Color AccentColor{get;set;} public Color GoodColor{get;set;} public Color BadColor{get;set;}
    public Color SoftAccentColor{get;set;} public Color SoftGoodColor{get;set;} public Color SoftBadColor{get;set;} public Color TrackColor{get;set;}
    public Font TitleFont{get;set;} public Font DescFont{get;set;} public Font SmallFont{get;set;} public Font StrongFont{get;set;} public Font MetricFont{get;set;} public Font SymbolFont{get;set;}
    public string Title{get{return title;}set{title=value??"";Invalidate();}}
    public string Description{get{return desc;}set{desc=value??"";Invalidate();}}
    public string CountText{get{return countText;}set{countText=value??"";Invalidate();}}
    public string CountUnit{get{return countUnit;}set{countUnit=value??"";Invalidate();}}
    public string SecondaryLine{get{return secondary;}set{secondary=value??"";Invalidate();}}
    public string IntegrityText{get{return integrity;}set{integrity=value??"";Invalidate();}}
    public string Instruction{get{return instruction;}set{instruction=value??"";Invalidate();}}
    public bool InstructionIsError{get{return instructionIsError;}set{instructionIsError=value;Invalidate();}}
    public string Symbol{get{return symbol;}set{symbol=value??"↗";Invalidate();}}
    public bool HasBar{get{return hasBar;}set{hasBar=value;SyncMarquee();Invalidate();}}
    public bool HasCount{get{return hasCount;}set{hasCount=value;Invalidate();}}
    public bool HasMetrics{get{return hasMetrics;}set{hasMetrics=value;Invalidate();}}
    public bool HasIntegrity{get{return hasIntegrity;}set{hasIntegrity=value;Invalidate();}}
    public bool Success{get{return success;}set{success=value;Invalidate();}}
    public bool ErrorStyle{get{return errorStyle;}set{errorStyle=value;Invalidate();}}
    public string MetricValue1{get{return mv1;}set{mv1=value??"—";Invalidate();}}
    public string MetricCaption1{get{return mc1;}set{mc1=value??"";Invalidate();}}
    public string MetricValue2{get{return mv2;}set{mv2=value??"—";Invalidate();}}
    public string MetricCaption2{get{return mc2;}set{mc2=value??"";Invalidate();}}
    public string MetricValue3{get{return mv3;}set{mv3=value??"—";Invalidate();}}
    public string MetricCaption3{get{return mc3;}set{mc3=value??"";Invalidate();}}
    public string StateKey{get{return stateKey;}set{if(stateKey==value)return;stateKey=value;if(motion!=null){motion.Snap(0);motion.To(1,220);}Invalidate();}}
    public void PlayEntrance(){if(motion==null)return;motion.Snap(0);motion.To(1,220);}
    public StagePanel(){
      DoubleBuffered=true;ResizeRedraw=true;TabStop=false;AccessibleRole=AccessibleRole.StaticText;
      motion=new LocalMotion(this);marquee=new Timer{Interval=16};marquee.Tick+=delegate{if(HasBar&&UiRender.Live(this))Invalidate();else marquee.Stop();};
      SymbolFont=Font;
    }
    private Form hookedForm;
    private void SyncMarquee(){if(marquee==null)return;if(hasBar&&LocalMotion.Allowed&&UiRender.Live(this)){if(!marquee.Enabled)marquee.Start();}else marquee.Stop();}
    private void FormStateChanged(object sender,EventArgs e){SyncMarquee();}
    protected override void OnHandleCreated(EventArgs e){
      base.OnHandleCreated(e);
      Form form=FindForm();
      if(!object.ReferenceEquals(form,hookedForm)){
        if(hookedForm!=null){hookedForm.Resize-=FormStateChanged;hookedForm.VisibleChanged-=FormStateChanged;}
        hookedForm=form;
        if(hookedForm!=null){hookedForm.Resize+=FormStateChanged;hookedForm.VisibleChanged+=FormStateChanged;}
      }
      SyncMarquee();
    }
    protected override void OnVisibleChanged(EventArgs e){base.OnVisibleChanged(e);SyncMarquee();}
    protected override void OnHandleDestroyed(EventArgs e){
      if(marquee!=null)marquee.Stop();if(motion!=null)motion.Snap(1);
      if(hookedForm!=null){hookedForm.Resize-=FormStateChanged;hookedForm.VisibleChanged-=FormStateChanged;hookedForm=null;}
      base.OnHandleDestroyed(e);
    }
    private int DrawLayout(Graphics g,int width,bool draw){
      float alpha=draw?motion.Value:1f;if(alpha<0)alpha=0;
      int A=(int)(255*Math.Max(0,Math.Min(1,alpha)));
      int inset=12;float wrap=Math.Max(80,width-inset*2);
      float y=16;
      if(draw){g.SmoothingMode=SmoothingMode.AntiAlias;g.TextRenderingHint=System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;}
      // symbol block
      float box=58;float symTop=y;
      Color symBg=success?SoftGoodColor:(errorStyle?SoftBadColor:SoftAccentColor);
      Color symFg=success?GoodColor:(errorStyle?BadColor:AccentColor);
      if(draw){
        GraphicsState symSaved=g.Save();
        float s=0.92f+0.08f*motion.Value;g.TranslateTransform(width/2f,symTop+box/2f);g.ScaleTransform(s,s);g.TranslateTransform(-width/2f,-(symTop+box/2f));
        using(GraphicsPath p=DrawingTools.Round(new RectangleF((width-box)/2f,symTop,box,box),14))using(Brush b=new SolidBrush(Color.FromArgb(A,symBg)))g.FillPath(b,p);
        using(var sf=new StringFormat{Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Center})using(Brush b=new SolidBrush(Color.FromArgb(A,symFg)))
          g.DrawString(symbol,SymbolFont,b,new RectangleF((width-box)/2f,symTop,box,box),sf);
        g.Restore(symSaved);
      }
      y+=box;
      // title
      y+=13;
      float th=0;
      if(title.Length>0){using(var sf=new StringFormat{Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Near}){using(var brush=new SolidBrush(Color.FromArgb(A,TextColor))){SizeF sz=g.MeasureString(title,TitleFont,new SizeF(wrap,10000),sf);th=sz.Height;if(draw)g.DrawString(title,TitleFont,brush,new RectangleF(inset,y,wrap,th+2),sf);}}}
      y+=th;
      // description
      if(desc.Length>0){y+=6;float dh=0;DrawWrapped(g,desc,DescFont,Color.FromArgb(A,MutedColor),inset,y,wrap,draw,ref dh);y+=dh;}
      if(hasBar){
        y+=14;float barX=(width-Math.Min(wrap,560))/2f;float barW=Math.Min(wrap,560);
        if(draw){
          using(GraphicsPath p=DrawingTools.Round(new RectangleF(barX,y,barW,6),3))using(Brush b=new SolidBrush(Color.FromArgb(A,TrackColor)))g.FillPath(b,p);
          float pill=barW*.28f;float t;if(LocalMotion.Allowed){double ms=clock.Elapsed.TotalMilliseconds%3200;t=(float)(ms<1600?ms/1600:1-(ms-1600)/1600);}else t=.35f;t=t*t*(3-2*t);
          using(GraphicsPath p=DrawingTools.Round(new RectangleF(barX+(barW-pill)*t,y,pill,6),3))using(Brush b=new SolidBrush(Color.FromArgb(A,AccentColor)))g.FillPath(b,p);
        }
        y+=6+8;
      }
      if(hasCount){
        string c=countText.Length>0?countText:"—";
        SizeF cs=draw?g.MeasureString(c,StrongFont):TextRenderer.MeasureText(c,StrongFont);
        SizeF us=draw?g.MeasureString(countUnit,DescFont):TextRenderer.MeasureText(countUnit,DescFont);
        float totalW=cs.Width+us.Width;float x=Math.Max(inset,(width-totalW)/2f);float h=Math.Max(cs.Height,us.Height);
        if(draw){
          using(var sf=new StringFormat{Alignment=StringAlignment.Near,LineAlignment=StringAlignment.Near})using(Brush b=new SolidBrush(Color.FromArgb(A,TextColor))){
            g.DrawString(c,StrongFont,b,new PointF(x,y),sf);g.DrawString(countUnit,DescFont,b,new PointF(x+cs.Width,y+Math.Max(0,(StrongFont.Height-DescFont.Height)/2f)),sf);
          }
        }
        y+=h;
      }
      if(secondary.Length>0){y+=3;float sh=0;DrawWrapped(g,secondary,SmallFont,Color.FromArgb(A,MutedColor),inset,y,wrap,draw,ref sh);y+=sh;}
      if(hasMetrics){
        y+=14;float w=width-inset*2;float col=w/3f;string[] vals={mv1,mv2,mv3};string[] caps={mc1,mc2,mc3};
        float maxV=0,maxC=0;for(int i=0;i<3;i++){SizeF v=draw?g.MeasureString(vals[i],MetricFont):TextRenderer.MeasureText(vals[i],MetricFont);SizeF c=draw?g.MeasureString(caps[i],SmallFont):TextRenderer.MeasureText(caps[i],SmallFont);if(v.Height>maxV)maxV=v.Height;if(c.Height>maxC)maxC=c.Height;}
        if(draw){
          using(var sf=new StringFormat{Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Near}){
            for(int i=0;i<3;i++){
              float cx=inset+col*i;
              using(Brush b=new SolidBrush(Color.FromArgb(A,TextColor)))g.DrawString(vals[i],MetricFont,b,new RectangleF(cx,y,col,maxV+2),sf);
              using(Brush b=new SolidBrush(Color.FromArgb(A,MutedColor)))g.DrawString(caps[i],SmallFont,b,new RectangleF(cx,y+maxV+1,col,maxC+2),sf);
            }
          }
        }
        y+=maxV+maxC+1;
      }
      if(hasIntegrity&&integrity.Length>0){y+=6;float ih=0;DrawWrapped(g,integrity,DescFont,Color.FromArgb(A,GoodColor),inset,y,wrap,draw,ref ih);y+=ih;}
      if(instruction.Length>0){y+=6;float nh=0;DrawWrapped(g,instruction,SmallFont,Color.FromArgb(A,instructionIsError?BadColor:MutedColor),inset,y,wrap,draw,ref nh);y+=nh;}
      float total=y+16;if(total<210)total=210;return (int)Math.Ceiling(total);
    }
    private static void DrawWrapped(Graphics g,string text,Font font,Color color,float x,float y,float width,bool draw,ref float height){
      using(var sf=new StringFormat{Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Near,Trimming=StringTrimming.None}){
        SizeF sz=g.MeasureString(text,font,new SizeF(width,10000),sf);height=sz.Height;
        if(draw){using(Brush b=new SolidBrush(color))g.DrawString(text,font,b,new RectangleF(x,y,width,height+2),sf);}
      }
    }
    public int GetPreferredHeight(int width){using(Graphics g=CreateGraphics())return DrawLayout(g,Math.Max(120,width),false);}
    protected override void OnPaint(PaintEventArgs e){
      e.Graphics.Clear(Parent==null?BackColor:Parent.BackColor);
      float alpha=motion.Value;float off=(1-alpha)*6f;
      GraphicsState saved=e.Graphics.Save();e.Graphics.TranslateTransform(0,off);
      DrawLayout(e.Graphics,Width,true);
      e.Graphics.Restore(saved);
    }
    protected override AccessibleObject CreateAccessibilityInstance(){return new StageAccessible(this);}
    private class StageAccessible:ControlAccessibleObject{private StagePanel owner;public StageAccessible(StagePanel c):base(c){owner=c;}public override string Name{get{return owner.AccessibleName??owner.Title;}set{owner.AccessibleName=value;}}public override string Description{get{return owner.AccessibleDescription??owner.Description;}}public override AccessibleRole Role{get{return AccessibleRole.StaticText;}}}
    protected override void Dispose(bool disposing){if(disposing){if(motion!=null)motion.Dispose();if(marquee!=null)marquee.Dispose();}base.Dispose(disposing);}
  }
}
'@ + (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'assistant-controls.cs') -Raw -Encoding UTF8))
}

function Get-PackerVersion {
  try {
    $meta = Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($meta.version -match '^\d+\.\d+\.\d+') { return [string]$meta.version }
  } catch {}
  return '0.8.1'
}

function Get-SystemDarkTheme {
  try {
    $setting = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -Name AppsUseLightTheme -ErrorAction SilentlyContinue
    return $null -ne $setting -and $setting.AppsUseLightTheme -eq 0
  } catch { return $false }
}

function New-PackerAssistantView([string]$Target) {
  $version = Get-PackerVersion
  $form=New-Object PackerViews.BufferedForm
  $form.Text='环境备份 · 独立助手';$form.StartPosition='CenterScreen';$form.TopMost=$true
  $form.AutoScaleMode='Dpi';$form.AutoScaleDimensions=New-Object Drawing.SizeF(96,96)
  $form.Size=New-Object Drawing.Size(808,560);$form.FormBorderStyle='FixedDialog';$form.MaximizeBox=$false;$form.MinimizeBox=$true;$form.SizeGripStyle='Hide'
  $form.Font=New-Object Drawing.Font('Microsoft YaHei UI',10.5)
  $form.AccessibleName='环境备份独立助手'

  $fonts=@{
    title=New-Object Drawing.Font('Microsoft YaHei UI',16.5,[Drawing.FontStyle]::Bold)
    h2=New-Object Drawing.Font('Microsoft YaHei UI',12.75,[Drawing.FontStyle]::Bold)
    bold=New-Object Drawing.Font('Microsoft YaHei UI',10.5,[Drawing.FontStyle]::Bold)
    small=New-Object Drawing.Font('Microsoft YaHei UI',9)
    smallBold=New-Object Drawing.Font('Microsoft YaHei UI',9,[Drawing.FontStyle]::Bold)
    metric=New-Object Drawing.Font('Microsoft YaHei UI',15,[Drawing.FontStyle]::Bold)
    symbol=New-Object Drawing.Font('Segoe UI Symbol',20)
    mono=New-Object Drawing.Font('Consolas',9.5)
    log=New-Object Drawing.Font('Microsoft YaHei UI',9)
  }

  $viewport=New-Object PackerViews.ScrollViewport;$viewport.Dock='Fill';$form.Controls.Add($viewport);$hostPanel=$viewport.Content
  $fade=New-Object PackerViews.ThemeFade;$form.Controls.Add($fade);$fade.BringToFront()

  $card=New-Object PackerViews.RoundSurface;$card.Radius=14;$card.Dock='None';$card.Padding=New-Object Windows.Forms.Padding(24);$hostPanel.Controls.Add($card)
  $root=New-Object PackerViews.BufferedTableLayoutPanel;$root.Dock='None';$root.AutoSize=$true;$root.AutoSizeMode='GrowAndShrink';$root.ColumnCount=1;$root.RowCount=10
  [void]$root.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle('Percent',100)))
  for($i=0;$i -lt 10;$i++){[void]$root.RowStyles.Add((New-Object Windows.Forms.RowStyle('AutoSize')))}
  $card.Controls.Add($root)

  function New-Label([string]$Text,[Drawing.Font]$Font,[bool]$Wrap=$false){
    $l=New-Object Windows.Forms.Label;$l.Text=$Text;$l.AutoSize=$true;$l.Font=$Font;$l.BackColor=[Drawing.Color]::Transparent;$l.Margin=New-Object Windows.Forms.Padding(0)
    if($Wrap){$l.MaximumSize=New-Object Drawing.Size(400,0)}
    return $l
  }

  # Header: brand on the left, single theme toggle on the right.
  $header=New-Object PackerViews.BufferedTableLayoutPanel;$header.Dock='Fill';$header.AutoSize=$true;$header.AutoSizeMode='GrowAndShrink';$header.ColumnCount=2;$header.RowCount=1;$header.Margin=New-Object Windows.Forms.Padding(0,0,0,2)
  [void]$header.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle('Percent',100)));[void]$header.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle('AutoSize')))
  [void]$header.RowStyles.Add((New-Object Windows.Forms.RowStyle('AutoSize')))
  $brandBox=New-Object PackerViews.BufferedTableLayoutPanel;$brandBox.Dock='Fill';$brandBox.AutoSize=$true;$brandBox.AutoSizeMode='GrowAndShrink';$brandBox.ColumnCount=1;$brandBox.RowCount=2;$brandBox.Margin=New-Object Windows.Forms.Padding(0)
  [void]$brandBox.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle('Percent',100)));[void]$brandBox.RowStyles.Add((New-Object Windows.Forms.RowStyle('AutoSize')));[void]$brandBox.RowStyles.Add((New-Object Windows.Forms.RowStyle('AutoSize')))
  $brandTitle=New-Label '环境备份 · 独立助手' $fonts.title;$brandSub=New-Label "DSH Environment Packer · $version" $fonts.small
  $brandBox.Controls.Add($brandTitle,0,0);$brandBox.Controls.Add($brandSub,0,1)
  $themeBtn=New-Object PackerViews.RoundButton;$themeBtn.Text='切换主题';$themeBtn.AutoSize=$true;$themeBtn.Anchor='Top,Right';$themeBtn.Margin=New-Object Windows.Forms.Padding(12,2,0,0);$themeBtn.AccessibleName='切换主题'
  $header.Controls.Add($brandBox,0,0);$header.Controls.Add($themeBtn,1,0);$root.Controls.Add($header,0,0)

  # Five-step stage indicator.
  $steps=New-Object PackerViews.WizardSteps;$steps.Font=$fonts.small;$steps.Dock='Fill';$steps.Height=64;$steps.Margin=New-Object Windows.Forms.Padding(0,14,0,6);$root.Controls.Add($steps,0,1)

  # Central stage content (drawn with smooth transitions).
  $stage=New-Object PackerViews.StagePanel;$stage.Dock='Fill';$stage.TitleFont=$fonts.title;$stage.DescFont=$form.Font;$stage.SmallFont=$fonts.small;$stage.StrongFont=$fonts.bold;$stage.MetricFont=$fonts.metric;$stage.SymbolFont=$fonts.symbol
  $stage.Margin=New-Object Windows.Forms.Padding(0);$root.Controls.Add($stage,0,2)

  # Save location card (soft).
  $saveCard=New-Object PackerViews.RoundSurface;$saveCard.Radius=8;$saveCard.Dock='Fill';$saveCard.Padding=New-Object Windows.Forms.Padding(12);$saveCard.Margin=New-Object Windows.Forms.Padding(0,8,0,0);$saveCard.AutoSize=$false
  $saveTable=New-Object PackerViews.BufferedTableLayoutPanel;$saveTable.Dock='Top';$saveTable.AutoSize=$true;$saveTable.AutoSizeMode='GrowAndShrink';$saveTable.ColumnCount=1;$saveTable.RowCount=2;$saveTable.BackColor=[Drawing.Color]::Transparent
  [void]$saveTable.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle('Percent',100)));[void]$saveTable.RowStyles.Add((New-Object Windows.Forms.RowStyle('AutoSize')));[void]$saveTable.RowStyles.Add((New-Object Windows.Forms.RowStyle('AutoSize')))
  $saveHead=New-Object PackerViews.BufferedTableLayoutPanel;$saveHead.Dock='Fill';$saveHead.AutoSize=$true;$saveHead.AutoSizeMode='GrowAndShrink';$saveHead.ColumnCount=2;$saveHead.RowCount=1;$saveHead.Margin=New-Object Windows.Forms.Padding(0);$saveHead.BackColor=[Drawing.Color]::Transparent
  [void]$saveHead.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle('Percent',100)));[void]$saveHead.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle('AutoSize')))
  [void]$saveHead.RowStyles.Add((New-Object Windows.Forms.RowStyle('AutoSize')))
  $targetCaption=New-Label '备份保存位置' $fonts.bold;$targetCaption.Dock='Fill';$targetCaption.TextAlign='MiddleLeft';$targetCaption.Margin=New-Object Windows.Forms.Padding(0,0,8,0)
  $copyPath=New-Object PackerViews.RoundButton;$copyPath.Text='复制路径';$copyPath.AutoSize=$true;$copyPath.AccessibleName='复制备份保存位置路径';$copyPath.Tag='复制路径'
  $saveHead.Controls.Add($targetCaption,0,0);$saveHead.Controls.Add($copyPath,1,0)
  $pathBox=New-Object PackerViews.BufferedPanel;$pathBox.Dock='Fill';$pathBox.Margin=New-Object Windows.Forms.Padding(0,6,0,0)
  $destination=New-Object Windows.Forms.TextBox;$destination.ReadOnly=$true;$destination.Multiline=$false;$destination.WordWrap=$false;$destination.BorderStyle='None';$destination.Dock='Fill';$destination.Text=$Target;$destination.Font=$fonts.mono;$destination.AccessibleName='备份保存位置路径';$destination.ShortcutsEnabled=$true
  $pathBox.Controls.Add($destination)
  $saveTable.Controls.Add($saveHead,0,0);$saveTable.Controls.Add($pathBox,0,1);$saveCard.Controls.Add($saveTable);$root.Controls.Add($saveCard,0,3)

  # Task details disclosure.
  $detailToggle=New-Object PackerViews.RoundButton;$detailToggle.Text='任务详情 ▸';$detailToggle.Quiet=$true;$detailToggle.LeftAligned=$true;$detailToggle.AutoSize=$true;$detailToggle.Margin=New-Object Windows.Forms.Padding(0,10,0,0);$detailToggle.AccessibleName='展开或收起任务详情';$detailToggle.AccessibleDescription='任务详情已收起';$root.Controls.Add($detailToggle,0,4)

  $logs=New-Object PackerViews.RoundSurface;$logs.Radius=8;$logs.Dock='Fill';$logs.Height=180;$logs.Visible=$false;$logs.Padding=New-Object Windows.Forms.Padding(10);$logs.Margin=New-Object Windows.Forms.Padding(0,6,0,0)
  $label=New-Object PackerViews.LogTextBox;$label.Multiline=$true;$label.ReadOnly=$true;$label.WordWrap=$true;$label.ScrollBars='None';$label.Dock='Fill';$label.BorderStyle='None';$label.Font=$fonts.log;$label.AccessibleName='完整任务详情，只读';$label.TabIndex=11;$label.Text='等待任务开始。'
  $logScroll=New-Object PackerViews.LogScrollBar;$logScroll.Editor=$label;$logScroll.Dock='Right';$logScroll.Width=12;$logScroll.AccessibleName='任务详情滚动位置';$logScroll.TabIndex=12
  $logs.Controls.Add($label);$logs.Controls.Add($logScroll);$root.Controls.Add($logs,0,5)

  # Recovery instructions, shown only after a verified success.
  $recovery=New-Object PackerViews.RoundSurface;$recovery.Radius=10;$recovery.Dock='Fill';$recovery.Padding=New-Object Windows.Forms.Padding(16);$recovery.Margin=New-Object Windows.Forms.Padding(0,14,0,0);$recovery.Visible=$false;$recovery.AutoSize=$false
  $recoveryTable=New-Object PackerViews.BufferedTableLayoutPanel;$recoveryTable.Dock='Top';$recoveryTable.AutoSize=$true;$recoveryTable.AutoSizeMode='GrowAndShrink';$recoveryTable.ColumnCount=1;$recoveryTable.RowCount=8;$recoveryTable.BackColor=[Drawing.Color]::Transparent
  [void]$recoveryTable.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle('Percent',100)))
  for($i=0;$i -lt 8;$i++){[void]$recoveryTable.RowStyles.Add((New-Object Windows.Forms.RowStyle('AutoSize')))}
  $recoveryTitle=New-Label '备份完成后如何使用' $fonts.h2;$recoveryTitle.Margin=New-Object Windows.Forms.Padding(0,0,0,6)
  $recoverySub=New-Label '无需安装恢复器，也无需提前安装本插件。' $fonts.small
  $recoverySteps=@(
    '将完整备份文件夹复制到目标电脑。',
    '打开目标电脑上的 DeepSeek Harness。',
    '将备份文件夹的实际路径提供给 Agent。',
    '请 Agent 先检查备份并制定恢复计划；涉及覆盖或改写时，必须先由你明确授权。'
  )
  $recoveryStepLabels=New-Object 'System.Collections.Generic.List[Windows.Forms.Control]'
  $recoveryStepNumbers=New-Object 'System.Collections.Generic.List[Windows.Forms.Control]'
  $recoveryTable.Controls.Add($recoveryTitle,0,0);$recoveryTable.Controls.Add($recoverySub,0,1)
  for($i=0;$i -lt $recoverySteps.Count;$i++){
    $stepRow=New-Object PackerViews.BufferedTableLayoutPanel;$stepRow.Dock='Fill';$stepRow.AutoSize=$true;$stepRow.AutoSizeMode='GrowAndShrink';$stepRow.ColumnCount=2;$stepRow.RowCount=1;$stepRow.Margin=New-Object Windows.Forms.Padding(0,4,0,0);$stepRow.BackColor=[Drawing.Color]::Transparent
    [void]$stepRow.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle('Absolute',22)));[void]$stepRow.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle('Percent',100)))
    [void]$stepRow.RowStyles.Add((New-Object Windows.Forms.RowStyle('AutoSize')))
    $num=New-Label (($i+1).ToString()+'.') $form.Font;$num.Margin=New-Object Windows.Forms.Padding(0,0,0,0)
    $txt=New-Label $recoverySteps[$i] $form.Font $true;$txt.Margin=New-Object Windows.Forms.Padding(0,0,0,0)
    $recoveryStepNumbers.Add($num);$recoveryStepLabels.Add($txt)
    $stepRow.Controls.Add($num,0,0);$stepRow.Controls.Add($txt,1,0);$recoveryTable.Controls.Add($stepRow,0,(2+$i))
  }
  $promptBox=New-Object PackerViews.RoundSurface;$promptBox.Radius=8;$promptBox.Dock='Fill';$promptBox.Padding=New-Object Windows.Forms.Padding(12);$promptBox.Margin=New-Object Windows.Forms.Padding(0,10,0,0);$promptBox.AutoSize=$false
  $promptText=New-Label '请读取我提供的 DSH 环境备份文件夹，先检查备份结构、完整性、版本差异及本机环境，并向我说明可恢复内容与潜在冲突。请先制定恢复计划，保护目标环境已有数据；未经我明确授权，不得覆盖、删除或改写现有数据。遇到无法确定的事项，请暂停并询问我。' $form.Font $true
  $promptBox.Controls.Add($promptText)
  $promptCopyRow=New-Object PackerViews.BufferedPanel;$promptCopyRow.Dock='Fill';$promptCopyRow.AutoSize=$true;$promptCopyRow.Margin=New-Object Windows.Forms.Padding(0,8,0,0);$promptCopyRow.BackColor=[Drawing.Color]::Transparent
  $copyPrompt=New-Object PackerViews.RoundButton;$copyPrompt.Text='复制恢复指令';$copyPrompt.AutoSize=$true;$copyPrompt.AccessibleName='复制恢复指令';$copyPrompt.Tag='复制恢复指令';$copyPrompt.Location=New-Object Drawing.Point(0,0)
  $promptCopyRow.Controls.Add($copyPrompt)
  $resultNote=New-Label 'API Key 需要在目标环境重新配置。文件完整性校验通过不代表目标环境恢复验证通过。' $fonts.small $true;$resultNote.Margin=New-Object Windows.Forms.Padding(0,8,0,0)
  $recoveryTable.Controls.Add($promptBox,0,6);$recoveryTable.Controls.Add($promptCopyRow,0,6);$recoveryTable.SetRowSpan($promptBox,1)
  # Rebuild: prompt, copy button, note are in separate rows 4..7 using a compact nested flow.
  $recoveryTable.Controls.Remove($promptBox);$recoveryTable.Controls.Remove($promptCopyRow)
  $recoveryPromptWrap=New-Object PackerViews.BufferedTableLayoutPanel;$recoveryPromptWrap.Dock='Fill';$recoveryPromptWrap.AutoSize=$true;$recoveryPromptWrap.AutoSizeMode='GrowAndShrink';$recoveryPromptWrap.ColumnCount=1;$recoveryPromptWrap.RowCount=3;$recoveryPromptWrap.Margin=New-Object Windows.Forms.Padding(0,0,0,0);$recoveryPromptWrap.BackColor=[Drawing.Color]::Transparent
  [void]$recoveryPromptWrap.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle('Percent',100)))
  for($i=0;$i -lt 3;$i++){[void]$recoveryPromptWrap.RowStyles.Add((New-Object Windows.Forms.RowStyle('AutoSize')))}
  $recoveryPromptWrap.Controls.Add($promptBox,0,0);$recoveryPromptWrap.Controls.Add($promptCopyRow,0,1);$recoveryPromptWrap.Controls.Add($resultNote,0,2)
  $recoveryTable.Controls.Add($recoveryPromptWrap,0,6)
  $recovery.Controls.Add($recoveryTable);$root.Controls.Add($recovery,0,6)

  $durability=New-Label '' $fonts.small $true;$durability.Margin=New-Object Windows.Forms.Padding(0,10,0,0);$durability.Visible=$false;$root.Controls.Add($durability,0,7)

  $footerLine=New-Object PackerViews.BufferedPanel;$footerLine.Dock='Fill';$footerLine.Height=1;$footerLine.Margin=New-Object Windows.Forms.Padding(0,18,0,0);$root.Controls.Add($footerLine,0,8)
  $footer=New-Object PackerViews.BufferedPanel;$footer.Dock='Fill';$footer.Height=40;$footer.Margin=New-Object Windows.Forms.Padding(0,12,0,0)
  $warning=New-Label '备份可能包含私人数据，请妥善保管。' $fonts.small;$warning.AutoSize=$true
  $actions=New-Object Windows.Forms.FlowLayoutPanel;$actions.AutoSize=$true;$actions.AutoSizeMode='GrowAndShrink';$actions.WrapContents=$false;$actions.FlowDirection='RightToLeft';$actions.BackColor=[Drawing.Color]::Transparent;$actions.Margin=New-Object Windows.Forms.Padding(0)
  $open=New-Object PackerViews.RoundButton;$open.Text='打开备份文件夹';$open.Enabled=$false
  $retry=New-Object PackerViews.RoundButton;$retry.Text='返回重新检查';$retry.Visible=$false
  $confirmExit=New-Object PackerViews.RoundButton;$confirmExit.Text='我已正常退出，检查后继续';$confirmExit.Enabled=$false
  $cancel=New-Object PackerViews.RoundButton;$cancel.Text='取消任务'
  $actions.Controls.Add($open);$actions.Controls.Add($retry);$actions.Controls.Add($confirmExit);$actions.Controls.Add($cancel)
  $footer.Controls.Add($warning);$footer.Controls.Add($actions);$root.Controls.Add($footer,0,9)

  $view=@{
    form=$form;label=$label;logScroll=$logScroll;logs=$logs;viewport=$viewport;pageScroll=$viewport.ScrollBar;confirmExit=$confirmExit;cancel=$cancel;open=$open;retry=$retry;root=$root;header=$header;hostPanel=$hostPanel;
    card=$card;brandTitle=$brandTitle;brandSub=$brandSub;themeBtn=$themeBtn;steps=$steps;stage=$stage;saveCard=$saveCard;saveTable=$saveTable;saveHead=$saveHead;destination=$destination;copyPath=$copyPath;targetCaption=$targetCaption;
    detailToggle=$detailToggle;recovery=$recovery;recoveryTable=$recoveryTable;recoveryTitle=$recoveryTitle;recoverySub=$recoverySub;recoveryStepLabels=$recoveryStepLabels;recoveryStepNumbers=$recoveryStepNumbers;promptBox=$promptBox;promptText=$promptText;copyPrompt=$copyPrompt;resultNote=$resultNote;
    durability=$durability;footerLine=$footerLine;footer=$footer;warning=$warning;actions=$actions;Tip=(New-Object Windows.Forms.ToolTip);
    Phase='initial';LastPhase=$null;LastFiles=$null;FailureKnown=$false;LayingOut=$false;Fitting=$false;PendingLayout=$false;RecordDurable=$null;CancelPending=$false;Dark=$null;ThemeKey=$null;Target=$Target;OwnFonts=@($fonts.Values);Prompt='请读取我提供的 DSH 环境备份文件夹，先检查备份结构、完整性、版本差异及本机环境，并向我说明可恢复内容与潜在冲突。请先制定恢复计划，保护目标环境已有数据；未经我明确授权，不得覆盖、删除或改写现有数据。遇到无法确定的事项，请暂停并询问我。';Fonts=$fonts
  }
  $view.Tip.SetToolTip($destination,$Target)

  $layout={
    if($view.LayingOut -or $view.Fitting){return}
    if($form.WindowState -ne 'Normal' -or $form.ClientSize.Width -le 0 -or $form.ClientSize.Height -le 0){$view.PendingLayout=$true;return}
    $view.PendingLayout=$false
    $view.LayingOut=$true
    try{
      $root.SuspendLayout();$card.SuspendLayout();$form.SuspendLayout()
      $hostW=[Math]::Max(200,$hostPanel.ClientSize.Width)
      $cardW=[Math]::Min(760,[Math]::Max(280,$hostW-32))
      $card.Left=[Math]::Max(8,[int](($hostW-$cardW)/2))
      $card.Top=24
      if($card.Width -ne $cardW){$card.Width=$cardW}
      $root.Location=New-Object Drawing.Point(24,24)
      $innerW=[Math]::Max(160,$cardW-48)
      if($root.Width -ne $innerW){$root.Width=$innerW}
      $recoveryInner=[Math]::Max(120,$innerW-32)
      $promptText.MaximumSize=New-Object Drawing.Size([Math]::Max(120,$recoveryInner-24),0)
      $resultNote.MaximumSize=New-Object Drawing.Size([Math]::Max(120,$recoveryInner),0)
      $durability.MaximumSize=New-Object Drawing.Size([Math]::Max(120,$innerW),0)
      foreach($l in $view.recoveryStepLabels){$l.MaximumSize=New-Object Drawing.Size([Math]::Max(120,$recoveryInner-22),0)}
      $stage.Width=$innerW
      $stageHeight=$stage.GetPreferredHeight($innerW)
      if($stage.Height -ne $stageHeight){$stage.Height=$stageHeight}
      $destinationHeight=[Math]::Max($fonts.mono.Height+6,$destination.PreferredHeight)
      $pathBox.Height=$destinationHeight+2
      $destination.MinimumSize=New-Object Drawing.Size(0,([int]$destinationHeight))
      $promptBox.Height=[Math]::Max(30,$promptText.PreferredHeight)+24
      $promptCopyRow.Height=$copyPrompt.PreferredSize.Height+2
      $recovery.Height=80
      $saveCard.Height=50
      $warning.MaximumSize=New-Object Drawing.Size([Math]::Max(80,[int]($innerW*0.42)),0)
      $actions.PerformLayout()
      $aw=$actions.PreferredSize.Width;$ah=$actions.PreferredSize.Height
      if($aw -gt $innerW){$aw=$innerW}
      $wh=$warning.PreferredSize.Height
      $footer.Width=$innerW
      if($wh + $aw + 12 -le $innerW){
        $warning.Location=New-Object Drawing.Point(0,([Math]::Max(0,[int](($ah-$wh)/2))))
        $actions.Location=New-Object Drawing.Point([Math]::Max(0,($innerW-$aw)),0)
        $footer.Height=[Math]::Max($ah,$wh)
      }else{
        $warning.MaximumSize=New-Object Drawing.Size([Math]::Max(80,$innerW),0)
        $wh=$warning.PreferredSize.Height
        $warning.Location=New-Object Drawing.Point(0,0)
        $actions.Location=New-Object Drawing.Point([Math]::Max(0,($innerW-$aw)),($wh+8))
        $footer.Height=$wh+8+$ah
      }
    } finally {
      $root.ResumeLayout($false);$card.ResumeLayout($false);$form.ResumeLayout($false);$view.LayingOut=$false
    }
    & $view.FitHeight
    $view.LayingOut=$true
    try{
      $root.PerformLayout()
      $recoveryTable.PerformLayout()
      $recovery.Height=[Math]::Max(40,$recoveryTable.PreferredSize.Height+32)
      $saveTable.PerformLayout();$saveCard.Height=[Math]::Max(40,$saveTable.PreferredSize.Height+24)
      $root.PerformLayout()
      $rootHeight=[Math]::Max($root.Height,$root.PreferredSize.Height)
      if($rootHeight -lt 10){$rootHeight=0}
      $card.Height=[Math]::Max(80,[int]$rootHeight+48)
      $hostPanel.AutoScrollMinSize=New-Object Drawing.Size(0,([int]($card.Bottom+24)))
      $hostPanel.PerformLayout()
    } finally {$view.LayingOut=$false}
    & $view.FitHeight
    $root.Invalidate($true);$card.Invalidate();$hostPanel.Invalidate()
  }.GetNewClosure()
  $view.Layout=$layout

  $view.FitHeight={
    if($view.Fitting -or $view.LayingOut){return}
    if($form.WindowState -ne 'Normal' -or $form.ClientSize.Width -le 0 -or $form.ClientSize.Height -le 0){$view.PendingLayout=$true;return}
    $view.Fitting=$true
    try{
      $target=$view.card.Bottom+24
      $scale=$form.DeviceDpi/96.0
      $area=[Windows.Forms.Screen]::FromControl($form).WorkingArea
      $chrome=$form.Height-$form.ClientSize.Height
      $max=[Math]::Max(320,$area.Height-$chrome-24)
      $min=[int](460*$scale)
      $target=[Math]::Max($min,[Math]::Min($max,$target))
      if([Math]::Abs($form.ClientSize.Height-$target) -gt 2){$form.ClientSize=New-Object Drawing.Size($form.ClientSize.Width,$target)}
    }finally{$view.Fitting=$false}
  }.GetNewClosure()

  $sync={
    try{
      $view.SyncButtons()
    }catch{}
  }.GetNewClosure()

  $view.SyncButtons={
    $phase=[string]$view.Phase
    $terminal=$phase -in @('success','failed','cancelled','unknown','timeout')
    $waiting=$phase -in @('waiting','initial')
    $confirmExit.Visible=$waiting
    $open.Visible=$phase -eq 'success'
    $retry.Visible=$terminal -and $phase -ne 'success'
    $cancel.Visible=$true
    $cancel.Text=if($terminal){'关闭窗口'}else{'取消任务'}
    $confirmExit.Primary=$true;$open.Primary=$true;$retry.Primary=$true;$cancel.Primary=$false
    $copyPath.Enabled=-not [string]::IsNullOrWhiteSpace($destination.Text)
    if($phase -ne 'success'){$open.Enabled=$false}
    foreach($b in @($open,$retry,$confirmExit,$cancel)){$b.Invalidate();$b.Parent.Invalidate()}
    $actions.PerformLayout();$actions.Invalidate();$footer.Invalidate()
    & $view.Layout
  }.GetNewClosure()

  $applyTheme={
    try{
      if($null -eq $view.Dark){$view.Dark=Get-SystemDarkTheme}
      $dark=[bool]$view.Dark
      $high=[Windows.Forms.SystemInformation]::HighContrast
      $themeKey=@($dark,$high,[PackerViews.LocalMotion]::Allowed) -join '|'
      if($view.ThemeKey -ceq $themeKey){return}
      $oldBg=$form.BackColor
      $p=@{
        Bg=[Drawing.Color]::FromArgb(238,240,244);Surface=[Drawing.Color]::FromArgb(255,255,255);Soft=[Drawing.Color]::FromArgb(246,247,250);
        Text=[Drawing.Color]::FromArgb(32,35,43);Muted=[Drawing.Color]::FromArgb(105,113,127);Line=[Drawing.Color]::FromArgb(224,227,233);
        Brand=[Drawing.Color]::FromArgb(79,96,237);Good=[Drawing.Color]::FromArgb(22,128,75);Warn=[Drawing.Color]::FromArgb(154,104,27);WarnBg=[Drawing.Color]::FromArgb(255,249,237);WarnBorder=[Drawing.Color]::FromArgb(239,223,187);
        Bad=[Drawing.Color]::FromArgb(180,35,24);BadBg=[Drawing.Color]::FromArgb(255,241,240);BadBorder=[Drawing.Color]::FromArgb(242,197,194);
        BtnBorder=[Drawing.Color]::FromArgb(220,224,231);Focus=[Drawing.Color]::FromArgb(154,166,255);
        DotBack=[Drawing.Color]::FromArgb(238,240,244);SoftAccent=[Drawing.Color]::FromArgb(238,240,255);SoftGood=[Drawing.Color]::FromArgb(234,247,239);BarTrack=[Drawing.Color]::FromArgb(230,232,239)
      }
      if($dark){
        $p=@{
          Bg=[Drawing.Color]::FromArgb(23,25,32);Surface=[Drawing.Color]::FromArgb(35,38,47);Soft=[Drawing.Color]::FromArgb(48,52,64);
          Text=[Drawing.Color]::FromArgb(232,234,240);Muted=[Drawing.Color]::FromArgb(174,181,195);Line=[Drawing.Color]::FromArgb(59,64,77);
          Brand=[Drawing.Color]::FromArgb(79,96,237);Good=[Drawing.Color]::FromArgb(117,219,163);Warn=[Drawing.Color]::FromArgb(240,212,157);WarnBg=[Drawing.Color]::FromArgb(57,47,32);WarnBorder=[Drawing.Color]::FromArgb(92,74,42);
          Bad=[Drawing.Color]::FromArgb(255,170,164);BadBg=[Drawing.Color]::FromArgb(64,37,36);BadBorder=[Drawing.Color]::FromArgb(107,58,55);
          BtnBorder=[Drawing.Color]::FromArgb(220,224,231);Focus=[Drawing.Color]::FromArgb(154,166,255);
          DotBack=[Drawing.Color]::FromArgb(48,52,64);SoftAccent=[Drawing.Color]::FromArgb(238,240,255);SoftGood=[Drawing.Color]::FromArgb(234,247,239);BarTrack=[Drawing.Color]::FromArgb(59,64,77)
        }
      }
      if($high){
        $p.Bg=[Drawing.SystemColors]::Window;$p.Surface=$p.Bg;$p.Soft=$p.Bg;$p.Text=[Drawing.SystemColors]::WindowText;$p.Muted=$p.Text;$p.Line=$p.Text;$p.Brand=[Drawing.SystemColors]::Highlight;$p.Good=$p.Text;$p.Bad=$p.Text;$p.Warn=$p.Text;$p.WarnBg=$p.Bg;$p.WarnBorder=$p.Line;$p.BadBg=$p.Bg;$p.BadBorder=$p.Line;$p.BtnBorder=$p.Line;$p.Focus=[Drawing.SystemColors]::Highlight;
      }
      $view.Palette=$p;$view.HighContrast=$high
      $form.BackColor=$p.Bg;$form.ForeColor=$p.Text;$form.CaptionText=$p.Text
      $form.SetDarkChrome($dark)
      $viewport.BackColor=$p.Bg;$hostPanel.BackColor=$p.Bg;$root.BackColor=$p.Surface;$card.BackColor=$p.Surface;$card.BorderColor=$p.Line
      $fade.BackColor=$p.Surface
      $header.BackColor=$p.Surface;$brandBox.BackColor=$p.Surface;$saveHead.BackColor=$p.Soft;$saveTable.BackColor=$p.Soft;$saveCard.BackColor=$p.Soft;$saveCard.BorderColor=$p.Soft
      $pathBox.BackColor=$p.Soft;$destination.BackColor=$p.Soft;$destination.ForeColor=$p.Text
      foreach($l in @($brandTitle,$targetCaption,$recoveryTitle,$promptText)){$l.ForeColor=$p.Text}
      foreach($l in @($brandSub,$warning,$resultNote,$durability)){$l.ForeColor=if($l -eq $durability){$p.Bad}else{$p.Muted}}
      $recoverySub.ForeColor=$p.Muted
      foreach($l in $view.recoveryStepLabels){$l.ForeColor=$p.Text}
      foreach($l in $view.recoveryStepNumbers){$l.ForeColor=$p.Muted}
      $logs.BackColor=$p.Surface;$logs.BorderColor=$p.Line;$label.BackColor=$p.Surface;$label.ForeColor=$p.Muted
      $logScroll.BackColor=$p.Surface;$logScroll.ThumbColor=$p.Muted;$logScroll.TrackColor=$p.Surface
      $footerLine.BackColor=$p.Line;$footer.BackColor=$p.Surface;$actions.BackColor=$p.Surface
      $recovery.BackColor=$p.Surface;$recovery.BorderColor=$p.Line;$recoveryTable.BackColor=$p.Surface;$recoveryPromptWrap.BackColor=$p.Surface;$promptBox.BackColor=$p.Soft;$promptBox.BorderColor=$p.Soft;$promptCopyRow.BackColor=$p.Surface;$recoveryTitle.BackColor=$p.Surface;$recoverySub.BackColor=$p.Surface;$resultNote.BackColor=$p.Surface;$promptText.BackColor=$p.Soft;$durability.BackColor=$p.Surface;foreach($l in $view.recoveryStepLabels){$l.BackColor=$p.Surface};foreach($l in $view.recoveryStepNumbers){$l.BackColor=$p.Surface}
      $steps.BackColor=$p.Surface;$steps.Accent=$p.Brand;$steps.Muted=$p.Muted;$steps.LineColor=$p.Line;$steps.DotBack=$p.DotBack;$steps.ErrorColor=$p.Bad;$steps.OnAccent=[Drawing.Color]::White
      $stage.BackColor=$p.Surface;$stage.TextColor=$p.Text;$stage.MutedColor=$p.Muted;$stage.AccentColor=$p.Brand;$stage.GoodColor=$p.Good;$stage.BadColor=$p.Bad;$stage.SoftAccentColor=$p.SoftAccent;$stage.SoftGoodColor=$p.SoftGood;$stage.SoftBadColor=$p.BadBg;$stage.TrackColor=$p.BarTrack
      $detailToggle.Quiet=$true;$detailToggle.Surface=$p.Surface;$detailToggle.BackColor=$p.Surface;$detailToggle.ForeColor=$p.Muted;$detailToggle.LineColor=$p.Line;$detailToggle.FocusColor=$p.Focus;$detailToggle.DisabledFill=$p.Surface;$detailToggle.DisabledText=[PackerViews.DrawingTools]::Blend($p.Muted,$p.Surface,.45);$detailToggle.DisabledLine=$p.Surface;$detailToggle.Accent=$p.Brand;$detailToggle.OnAccent=[Drawing.Color]::White
      foreach($b in @($copyPath,$copyPrompt)){
        $b.Primary=$false;$b.Quiet=$false;$b.Accent=$p.Brand;$b.OnAccent=[Drawing.Color]::White;$b.LineColor=$p.BtnBorder;$b.Surface=$p.Surface;$b.ForeColor=$p.Text;$b.BackColor=$p.Surface
        $b.HoverFill=[PackerViews.DrawingTools]::Blend($p.Surface,$p.Text,.055);$b.PressedFill=[PackerViews.DrawingTools]::Blend($p.Surface,$p.Text,.11)
        $b.DisabledFill=$p.Surface;$b.DisabledText=[PackerViews.DrawingTools]::Blend($p.Text,$p.Surface,.45);$b.DisabledLine=[PackerViews.DrawingTools]::Blend($p.BtnBorder,$p.Surface,.55);$b.FocusColor=$p.Focus
      }
      $themeBtn.Quiet=$false;$themeBtn.LeftAligned=$false;$themeBtn.Accent=$p.Brand;$themeBtn.OnAccent=[Drawing.Color]::White;$themeBtn.LineColor=$p.BtnBorder;$themeBtn.Surface=$p.Surface;$themeBtn.ForeColor=$p.Text;$themeBtn.BackColor=$p.Surface;$themeBtn.HoverFill=[PackerViews.DrawingTools]::Blend($p.Surface,$p.Text,.055);$themeBtn.PressedFill=[PackerViews.DrawingTools]::Blend($p.Surface,$p.Text,.11);$themeBtn.DisabledFill=$p.Surface;$themeBtn.DisabledText=[PackerViews.DrawingTools]::Blend($p.Text,$p.Surface,.45);$themeBtn.DisabledLine=[PackerViews.DrawingTools]::Blend($p.BtnBorder,$p.Surface,.55);$themeBtn.FocusColor=$p.Focus
      foreach($b in @($confirmExit,$cancel,$open,$retry)){
        $b.Quiet=$false;$b.Accent=$p.Brand;$b.OnAccent=[Drawing.Color]::White;$b.LineColor=$p.BtnBorder;$b.Surface=$p.Surface;$b.ForeColor=$p.Text;$b.BackColor=$p.Surface
        $b.HoverFill=[PackerViews.DrawingTools]::Blend($p.Surface,$p.Text,.055);$b.PressedFill=[PackerViews.DrawingTools]::Blend($p.Surface,$p.Text,.11)
        $b.DisabledFill=[PackerViews.DrawingTools]::Blend($p.Brand,$p.Surface,.45);$b.DisabledText=[PackerViews.DrawingTools]::Blend([Drawing.Color]::White,$p.Surface,.45);$b.DisabledLine=[PackerViews.DrawingTools]::Blend($p.Brand,$p.Surface,.45);$b.FocusColor=$p.Focus
      }
      & $view.PaintPhase
      $view.ThemeKey=$themeKey
      if($oldBg -ne [Drawing.Color]::Empty -and $oldBg -ne $p.Bg -and $form.Visible){$fade.Play($oldBg,200)}
      & $view.Layout
      $form.Invalidate($true)
    }catch{# Display preferences must never cancel an active backup.
    }
  }.GetNewClosure();$view.ApplyTheme=$applyTheme

  $view.PaintPhase={
    $phase=[string]$view.Phase
    $stage.Success=($phase -eq 'success')
    $stage.ErrorStyle=($phase -in @('failed','cancelled','unknown','timeout'))
    $glyphKind=$phase
    $detailToggle.AccessibleDescription=if($logs.Visible){'任务详情已展开'}else{'任务详情已收起'}
    $stage.Invalidate();$steps.Invalidate()
  }.GetNewClosure()

  $retry.Add_Click({$form.Close()}.GetNewClosure())
  $detailToggle.Add_Click({
    $logs.Visible=-not $logs.Visible
    $detailToggle.Text=if($logs.Visible){'任务详情 ▾'}else{'任务详情 ▸'}
    & $view.Layout
    if($logs.Visible){try{$hostPanel.ScrollControlIntoView($logs)}catch{}}
  }.GetNewClosure())
  $themeBtn.Add_Click({
    $view.Dark=-not [bool]$view.Dark
    $view.ThemeKey=$null
    & $view.ApplyTheme
  }.GetNewClosure())

  $copyTimer=New-Object Windows.Forms.Timer;$copyTimer.Interval=1400
  $copyTimer.Add_Tick({if($null -ne $view.CopyButton){$view.CopyButton.Text=[string]$view.CopyButton.Tag;$view.CopyButton=$null};$copyTimer.Stop()})
  $copyAction={
    param($button,$text)
    try{[Windows.Forms.Clipboard]::SetText([string]$text);$button.Text='已复制'}
    catch{$button.Text='复制失败'}
    $view.CopyButton=$button;$copyTimer.Stop();$copyTimer.Start()
    & $view.Layout
  }.GetNewClosure()
  $copyPath.Add_Click({& $copyAction $copyPath $destination.Text}.GetNewClosure())
  $copyPrompt.Add_Click({& $copyAction $copyPrompt $view.Prompt}.GetNewClosure())

  foreach($pair in @(@($destination,$pathBox))){
    $textBox=$pair[0];$surface=$pair[1]
    $textBox.Add_Enter({if($null -ne $view.Palette){$destination.BackColor=$view.Palette.Surface;if($surface -eq $pathBox){$saveCard.Invalidate()}}}.GetNewClosure())
    $textBox.Add_Leave({if($null -ne $view.Palette){$destination.BackColor=$view.Palette.Soft;$saveCard.Invalidate()}}.GetNewClosure())
  }
  foreach($button in @($confirmExit,$cancel,$open,$retry)){$button.Add_EnabledChanged({& $view.SyncButtons}.GetNewClosure());$button.Add_TextChanged({& $view.SyncButtons}.GetNewClosure())}
  $hostPanel.Add_SizeChanged($layout)
  $label.Add_TextChanged({
    if($label.Text -match '^正在初始化独立助手'){
      # The first line is the initial task detail; stage content is driven by task state only.
    }
  }.GetNewClosure())
  $restoreLayout={
    if($form.WindowState -eq 'Normal' -and $form.Visible -and $form.ClientSize.Width -gt 0 -and $view.PendingLayout){
      $view.PendingLayout=$false
      & $view.Layout
    }
  }.GetNewClosure()
  $form.Add_Resize($restoreLayout)
  $form.Add_VisibleChanged($restoreLayout)
  $form.Add_Shown({
    $form.FitWorkingArea((New-Object Drawing.Size(808,560)))
    & $view.Layout
    # Lightweight entrance: the centre block fades/slides in through its own
    # native paint transition. No control Opacity property is used.
    $view.stage.PlayEntrance()
  }.GetNewClosure())
  $form.Add_FormClosed({
    try{$fade.Visible=$false}catch{}
    $copyTimer.Stop();$copyTimer.Dispose();$view.Tip.Dispose()
    foreach($font in $view.OwnFonts){try{$font.Dispose()}catch{}}
  }.GetNewClosure())

  & $view.ApplyTheme
  & $view.SyncButtons
  $label.Text="正在初始化独立助手…`r`n请暂时不要退出 DSH。"
  Update-PackerAssistantState $view @{phase='initial';files=$null}
  return $view
}

function Format-PackerBytes([object]$Value) {
  try {
    $n=[double]$Value
    if([double]::IsNaN($n) -or [double]::IsInfinity($n) -or $n -lt 0){return '—'}
    if($n -ge 1GB){return ($n/1GB).ToString('0.00')+' GB'}
    if($n -ge 1MB){return ($n/1MB).ToString('0.00')+' MB'}
    if($n -ge 1KB){return ($n/1KB).ToString('0')+' KB'}
    return $n.ToString('0')+' B'
  } catch { return '—' }
}

function Set-PackerRecordDurability([hashtable]$View,[bool]$Durable) {
  $View.RecordDurable=$Durable
  if($Durable){
    $View.durability.Visible=$false
    $View.durability.Text=''
    if($View.Phase -eq 'success'){$View.resultNote.Text='API Key 需要在目标环境重新配置。文件完整性校验通过不代表目标环境恢复验证通过。'}
  } else {
    $View.durability.Text='结果记录未持久保存（ui-result.json 写入失败）。请保留此窗口并检查任务目录中的原始记录；备份完整性与结果记录的持久性分别判断。'
    $View.durability.Visible=$true
    if($View.Phase -eq 'success'){
      $base='API Key 需要在目标环境重新配置。文件完整性校验通过不代表目标环境恢复验证通过。'
      if($View.resultNote.Text -notmatch '结果记录未持久保存'){$View.resultNote.Text=$base+' 结果记录未持久保存，请勿仅凭本页认定结果已留档。'}
    }
  }
  $View.durability.AccessibleName=$View.durability.Text
  if($null -ne $View.Layout){& $View.Layout}
}

function Update-PackerAssistantState([hashtable]$View,$State) {
  # Existing records are observations, not new safety decisions. Missing failure stages stay unknown.
  try {
    $phase=[string]$State.phase
    $errorCode=if($State.error){[string]$State.error}else{''}
    $effective=$phase
    if($phase -eq 'success' -and $State.verified -ne $true){$effective='unknown'}
    if($phase -eq 'failed' -and $errorCode -eq 'DSH_EXIT_TIMEOUT'){$effective='timeout'}
    $cancelPending=($View.CancelPending -eq $true) -and -not ($effective -in @('success','failed','cancelled','unknown','timeout'))
    $renderKey=@($phase,$effective,$State.files,$State.verified,$State.verifyTotal,$State.bytes,$State.sessions,$errorCode,$State.failurePhase,$State.failedPhase,$State.writers,$State.exitConfirmed,$State.quitVerified,$State.target,$State.folderPresent,$State.at,$cancelPending) -join [char]31
    if($View.RenderKey -ceq $renderKey -and $View.ThemeKey){return}
    $stepMap=@{'waiting'=0;'exit-verified'=1;'scanning'=1;'checking-dependencies'=1;'writing'=2;'verifying'=3;'success'=4}
    if($phase -in @('waiting','exit-verified','scanning','checking-dependencies','writing','verifying')){$View.LastPhase=$phase}
    $num=0L;$validFiles=$null -ne $State.files -and [long]::TryParse([string]$State.files,[ref]$num) -and $num -ge 0
    if($validFiles -and $phase -ne 'failed'){$View.LastFiles=$num}
    $verifiedCount=0L;$validVerified=$null -ne $State.verified -and [long]::TryParse([string]$State.verified,[ref]$verifiedCount) -and $verifiedCount -ge 0
    $verifyTotal=0L;$hasVerifyTotal=$null -ne $State.verifyTotal -and [long]::TryParse([string]$State.verifyTotal,[ref]$verifyTotal) -and $verifyTotal -ge 0

    $View.Phase=$effective
    $View.FailureKnown=$false
    if($effective -eq 'failed'){
      $failurePhase=$null
      if($State.failurePhase -or $State.failedPhase){
        $candidate=[string]$(if($State.failurePhase){$State.failurePhase}else{$State.failedPhase})
        if($stepMap.ContainsKey($candidate)){$View.FailureKnown=$true;$failurePhase=$candidate}
      } elseif($View.LastPhase){$View.FailureKnown=$true;$failurePhase=$View.LastPhase}
      $View.FailurePhase=$failurePhase
    } else { $View.FailurePhase=$null }

    # Steps: success marks the first four done and the final step active; terminal
    # error/cancel/timeout states keep the five steps neutral like the design.
    if($effective -eq 'success'){$View.steps.Active=4;$View.steps.Complete=$false;$View.steps.PulseActive=$false}
    elseif($stepMap.ContainsKey($effective)){$View.steps.Active=$stepMap[$effective];$View.steps.Complete=$false;$View.steps.PulseActive=$true}
    else{$View.steps.Active=-1;$View.steps.Complete=$false;$View.steps.PulseActive=$false}
    $View.steps.FailureKnown=$false

    $title='';$desc='';$symbol='↗';$showBar=$false;$showCount=$false;$showMetrics=$false;$showIntegrity=$false
    $countText='';$countUnit='';$secondary='';$instruction='';$instructionError=$false;$integrity=''
    $mv1='—';$mc1='备份大小';$mv2='—';$mc2='文件数量';$mv3='—';$mc3='会话'
    $errorStyle=$false;$successStyle=$false

    switch($effective){
      'initial'{
        $title='正在连接独立助手';$desc='请暂时保持 DSH 运行，等待接管完成。';$symbol='↗'
      }
      'waiting'{
        $title=if($cancelPending){'正在取消任务'}elseif($State.exitConfirmed){'等待相关进程正常退出'}else{'请先退出 DSH'}
        $desc=if($cancelPending){'已收到取消请求，正在等待安全清理。请勿结束助手进程。'}else{'保存未完成的工作，通过 DSH 菜单或系统托盘正常退出所有 DSH 实例。'}
        $symbol='↗'
      }
      'exit-verified'{
        $title='正在检查环境';$desc='正在扫描数据目录并执行正式安全检查。';$symbol='⌕';$showBar=$true;$secondary='正在扫描 · 文件总量尚未确定'
      }
      'scanning'{
        $title='正在检查环境';$desc='正在扫描数据目录并执行正式安全检查。';$symbol='⌕';$showBar=$true;$secondary='正在扫描 · 文件总量尚未确定'
      }
      'checking-dependencies'{
        $title='正在检查环境';$desc='正在扫描数据目录并执行正式安全检查。';$symbol='⌕';$showBar=$true;$secondary='正在扫描 · 文件总量尚未确定'
      }
      'writing'{
        $title=if($cancelPending){'正在取消任务'}else{'正在复制文件'}
        $desc=if($cancelPending){'已收到取消请求，正在等待安全清理。请勿结束助手进程。'}else{'正在将环境数据保存到指定备份文件夹。'}
        $symbol='⇄';$showBar=$true;$showCount=$true
        $display=if($validFiles){$num}elseif($null -ne $View.LastFiles){[long]$View.LastFiles}else{-1L}
        $countText=if($display -ge 0){$display.ToString('N0')}else{'—'};$countUnit=' 个文件已处理'
        $secondary='当前阶段进行中 · 不代表整体百分比'
      }
      'verifying'{
        $title=if($cancelPending){'正在取消任务'}else{'正在验证备份'}
        $desc=if($cancelPending){'已收到取消请求，正在等待安全清理。请勿结束助手进程。'}else{'正在重新计算文件哈希，确认备份文件与校验清单一致。'}
        $symbol='◇';$showBar=$true;$showCount=$true
        $countText=if($validVerified){$verifiedCount.ToString('N0')}else{'—'}
        $countUnit=if($hasVerifyTotal){' 个文件已处理（共 '+$verifyTotal.ToString('N0')+' 个）'}else{' 个文件已处理'}
        $secondary='逐文件 SHA-256 校验 · 不估算整体百分比'
      }
      'success'{
        $successStyle=$true;$title='环境备份已完成';$desc='备份文件夹已生成，完整性校验通过。';$symbol='✓'
        $showMetrics=$true;$showIntegrity=$true;$integrity='✓ 逐文件 SHA-256 校验通过'
        $mv1=Format-PackerBytes $State.bytes
        $mv2=if($validFiles){$num.ToString('N0')}else{'—'}
        $mv3=if($null -ne $State.sessions -and [string]$State.sessions -match '^\d+$'){([long]$State.sessions).ToString('N0')}else{'—'}
      }
      'cancelled'{
        $errorStyle=$true;$title='任务已取消';$desc='任务已收到取消请求。请查看任务详情，确认已完成和未完成文件的实际处理情况。';$symbol='Ⅱ'
      }
      'timeout'{
        $errorStyle=$true;$title='等待退出超时';$desc='尚未确认所有 DSH 实例完全退出，因此没有开始正式备份。请检查仍在运行的实例后重试。';$symbol='!'
      }
      'unknown'{
        $errorStyle=$true;$title='结果未确认';$desc='协调器已退出，但没有可靠的完整终态；未报告成功的备份文件夹不能当作成功备份。';$symbol='!'
      }
      'failed'{
        $errorStyle=$true;$title='备份未完成';$symbol='!'
        $reason=switch -Regex ($errorCode){
          '^DECLARED_DEPENDENCY_MISSING$'{'Profile 声明的插件没有完整安装，任务已停止。请修复插件安装后重试。';break}
          '^TRANSITIVE_DEPENDENCY_MISSING$'{'有必需的传递依赖缺失，任务已停止。请修复插件安装后重试。';break}
          '^TARGET_EXISTS$'{'目标文件夹已存在，任务已停止；没有覆盖任何内容。请重新选择保存位置。';break}
          '^(TARGET_VOLUME_NOT_WRITABLE|EACCES|EPERM)$'{'目标目录无法写入，任务已停止。请检查权限或选择其他保存位置。';break}
          '^(TARGET_VOLUME_FULL|ENOSPC)$'{'目标磁盘空间不足，任务已停止。请选择其他保存位置。';break}
          '^(SOURCE_NOT_QUIESCENT|SOURCE_LEASE_FAILED|SOURCE_LEASE_TIMEOUT)$'{'源文件仍在写入或无法取得读锁，任务已停止。请关闭相关程序后重试。';break}
          '^WRITERS_RESTARTED$'{'检测到写入进程重新启动，任务已停止。请关闭相关程序后重试。';break}
          '^SOURCE_CHANGED$'{'备份期间源文件发生变化，任务已停止。请重新备份。';break}
          '^HASH_MISMATCH$'{'逐文件完整性校验失败，任务已停止；备份未通过验证。';break}
          '^BACKUP_TIMEOUT$'{'备份执行超时，任务已停止。请检查磁盘与文件占用后重试。';break}
          '^BACKUP_ABORTED$'{'任务已取消或中止。';break}
          default{'任务未能完成，请查看任务详情中的错误码与失败阶段。';break}
        }
        $desc=$reason
      }
      default{
        $errorStyle=$true;$title='结果未确认';$desc='任务状态未知；未确认的备份文件夹不得当作成功备份。';$symbol='!'
      }
    }

    # Apply stage content
    $View.stage.StateKey=($effective+$(if($cancelPending){'|cancel'}else{''}))
    $View.stage.Symbol=$symbol
    $View.stage.Title=$title
    $View.stage.Description=$desc
    $View.stage.HasBar=$showBar
    $View.stage.HasCount=$showCount
    $View.stage.CountText=$countText
    $View.stage.CountUnit=$countUnit
    $View.stage.SecondaryLine=$secondary
    $View.stage.HasMetrics=$showMetrics
    $View.stage.MetricValue1=$mv1;$View.stage.MetricCaption1=$mc1
    $View.stage.MetricValue2=$mv2;$View.stage.MetricCaption2=$mc2
    $View.stage.MetricValue3=$mv3;$View.stage.MetricCaption3=$mc3
    $View.stage.HasIntegrity=$showIntegrity
    $View.stage.IntegrityText=$integrity
    $View.stage.Instruction=$instruction
    $View.stage.InstructionIsError=$instructionError
    $View.stage.Success=$successStyle
    $View.stage.ErrorStyle=$errorStyle
    $View.stage.AccessibleName=($title+'。'+$desc)
    $accessory=@()
    if($showCount -and $countText -ne '—'){$accessory+=$countText+$countUnit}
    if($showMetrics){$accessory+="备份大小 $mv1，文件数量 $mv2，会话 $mv3"}
    if($showBar){$accessory+='当前阶段进度，百分比未知'}
    $View.stage.AccessibleDescription=(($desc+$(if($accessory.Count){' '+($accessory -join '；')}else{''})).Trim())

    # Recovery panel only after a verified success
    $View.recovery.Visible=$successStyle
    $View.resultNote.Text='API Key 需要在目标环境重新配置。文件完整性校验通过不代表目标环境恢复验证通过。'
    if($successStyle -and $View.RecordDurable -eq $false){$View.resultNote.Text=$View.resultNote.Text+' 结果记录未持久保存，请勿仅凭本页认定结果已留档。'}

    # Completion / timeout / error button state via SyncButtons; keep the
    # explicit waiting confirmation status in the detail log, never faked.
    & $View.PaintPhase
    & $View.SyncButtons
    & $View.Layout
    $View.RenderKey=$renderKey
  } catch {
    $View.stage.Title='阶段显示暂不可用';$View.stage.Description='请展开任务详情；本显示错误不改变任务状态。'
  }
}
