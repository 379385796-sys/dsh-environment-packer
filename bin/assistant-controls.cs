// Presentation only. Native numeric validation and popup keyboard handling are
// not part of the v0.8.1 assistant: the confirmed design uses a single theme
// toggle instead of a settings bar.
namespace PackerViews {
  // Shared paint gate: effects only tick while the window is visible and restored.
  // Minimizing a WinForms window leaves child controls Visible=true, so timers
  // must check the owning form's WindowState instead of control visibility alone.
  public static class UiRender {
    public static bool FormLive(Control control){
      try{
        if(control==null||control.IsDisposed)return false;
        Form form=control.FindForm();
        return form!=null&&!form.IsDisposed&&form.Visible&&form.WindowState!=FormWindowState.Minimized;
      }catch{return false;}
    }
    public static bool Live(Control control){
      try{
        if(control==null||control.IsDisposed||!control.Visible||!control.IsHandleCreated)return false;
        return FormLive(control);
      }catch{return false;}
    }
  }
  // A finite, local repaint only. Never animates window bounds or task state.
  public sealed class LocalMotion:System.IDisposable {
    [System.Runtime.InteropServices.DllImport("user32.dll",SetLastError=true)]
    private static extern bool SystemParametersInfo(uint action,uint param,[System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)] out bool enabled,uint flags);
    public static bool Allowed {get{bool enabled;return SystemInformation.UIEffectsEnabled&&!SystemInformation.HighContrast&&SystemParametersInfo(0x1042,0,out enabled,0)&&enabled;}}
    private Control owner;private Timer timer;private System.Diagnostics.Stopwatch clock=new System.Diagnostics.Stopwatch();
    private float start,target;private int duration;private bool reduced;
    public float Value {get;private set;}
    public bool Running {get{return timer.Enabled;}}
    public bool ReducedMotion {get{return reduced;}set{reduced=value;if(value)Snap(target);}}
    public LocalMotion(Control control){owner=control;timer=new Timer{Interval=16};timer.Tick+=Tick;owner.VisibleChanged+=VisibilityChanged;}
    public void Snap(float value){timer.Stop();clock.Stop();Value=target=value;if(owner!=null&&!owner.IsDisposed&&owner.IsHandleCreated)owner.Invalidate();}
    public void To(float value,int milliseconds){
      if(value==target&&timer.Enabled)return;
      start=Value;target=value;duration=milliseconds;
      if(reduced||!Allowed||!UiRender.Live(owner)||milliseconds<=0||start==target){Snap(target);return;}
      clock.Restart();timer.Start();
    }
    private void Tick(object sender,EventArgs e){
      if(reduced||!Allowed||!UiRender.Live(owner)){Snap(target);return;}
      float t=Math.Min(1,(float)clock.Elapsed.TotalMilliseconds/duration);float eased=1-(1-t)*(1-t)*(1-t);Value=start+(target-start)*eased;owner.Invalidate();if(t>=1){timer.Stop();clock.Stop();}
    }
    private void VisibilityChanged(object sender,EventArgs e){if(!owner.Visible)Snap(target);}
    public void Dispose(){if(owner!=null)owner.VisibleChanged-=VisibilityChanged;timer.Dispose();clock.Stop();}
  }
  // A short, non-blocking fade used only for the theme switch. The underlying
  // controls are already repainted with the new palette when this starts.
  public class ThemeFade:Control {
    private Timer timer;private System.Diagnostics.Stopwatch clock=new System.Diagnostics.Stopwatch();private Color tint;private int duration;
    public ThemeFade(){DoubleBuffered=true;ResizeRedraw=true;Dock=DockStyle.Fill;Visible=false;Enabled=false;TabStop=false;timer=new Timer{Interval=16};timer.Tick+=delegate{
      if(!UiRender.Live(this)){clock.Stop();timer.Stop();Visible=false;return;}
      if(clock.ElapsedMilliseconds>=duration){clock.Stop();timer.Stop();Visible=false;return;}
      Invalidate();
    };}
    public void Play(Color from,int milliseconds){
      if(!LocalMotion.Allowed||milliseconds<=0||!UiRender.FormLive(this)){Visible=false;return;}
      tint=from;duration=milliseconds;clock.Restart();Visible=true;BringToFront();timer.Start();Invalidate();
    }
    protected override void OnPaint(PaintEventArgs e){
      float t=duration<=0?1:Math.Min(1,(float)clock.Elapsed.TotalMilliseconds/duration);
      int alpha=(int)(255*(1-t)*(1-t));if(alpha<=0)return;
      using(Brush b=new SolidBrush(Color.FromArgb(alpha,tint)))e.Graphics.FillRectangle(b,ClientRectangle);
    }
    protected override void OnVisibleChanged(EventArgs e){base.OnVisibleChanged(e);if(!Visible&&timer!=null)timer.Stop();}
    protected override void OnHandleDestroyed(EventArgs e){if(timer!=null)timer.Stop();base.OnHandleDestroyed(e);}
    protected override void Dispose(bool disposing){if(disposing&&timer!=null)timer.Dispose();base.Dispose(disposing);}
  }
  // Keep the native read-only EDIT control (text, selection, keyboard and copy).
  // Only its scroll presentation is replaced; no log data is transformed.
  public class LogTextBox:TextBox {
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr h,int m,IntPtr w,IntPtr l);
    private int wheelRemainder;
    public event EventHandler ViewChanged;
    public int FirstVisibleLine{get{return IsHandleCreated?(int)SendMessage(Handle,0xCE,IntPtr.Zero,IntPtr.Zero):0;}}
    public int DisplayLineCount{get{return IsHandleCreated?(int)SendMessage(Handle,0xBA,IntPtr.Zero,IntPtr.Zero):1;}}
    public int VisibleLineCount{get{return Math.Max(1,(ClientSize.Height-4)/Math.Max(1,Font.Height));}}
    public int MaximumFirstLine{get{return Math.Max(0,DisplayLineCount-VisibleLineCount);}}
    public void ScrollToLine(int line){if(!IsHandleCreated)return;line=Math.Max(0,Math.Min(MaximumFirstLine,line));SendMessage(Handle,0xB6,IntPtr.Zero,new IntPtr(line-FirstVisibleLine));}
    private void NotifyView(){if(ViewChanged!=null)ViewChanged(this,EventArgs.Empty);}
    protected override void WndProc(ref Message m){
      if(m.Msg==0x20A){wheelRemainder+=(short)((m.WParam.ToInt64()>>16)&0xffff);int ticks=wheelRemainder/120;wheelRemainder-=ticks*120;int lines=SystemInformation.MouseWheelScrollLines;ScrollToLine(FirstVisibleLine-ticks*(lines<0?VisibleLineCount:lines));m.Result=IntPtr.Zero;return;}
      base.WndProc(ref m);if(m.Msg==0x115||m.Msg==0x101||m.Msg==0x202||m.Msg==0x5||m.Msg==0xB6||m.Msg==0xB7)NotifyView();
    }
  }
  public class LogScrollBar:Control {
    private LogTextBox editor;private ScrollableControl scrollPanel;private EventHandler changed;private ScrollEventHandler panelScroll;private LayoutEventHandler panelLayout;private bool dragging;private int anchorY,anchorLine;
    public Color ThumbColor{get;set;}public Color TrackColor{get;set;}
    public LogScrollBar(){DoubleBuffered=true;ResizeRedraw=true;TabStop=true;AccessibleRole=AccessibleRole.ScrollBar;Width=12;changed=delegate{Invalidate();};panelScroll=delegate{Invalidate();};panelLayout=delegate{Invalidate();};ThumbColor=Color.Gray;TrackColor=SystemColors.Control;}
    public LogTextBox Editor{get{return editor;}set{if(editor!=null){editor.ViewChanged-=changed;editor.TextChanged-=changed;editor.Resize-=changed;editor.FontChanged-=changed;editor.HandleCreated-=changed;}editor=value;if(editor!=null){editor.ViewChanged+=changed;editor.TextChanged+=changed;editor.Resize+=changed;editor.FontChanged+=changed;editor.HandleCreated+=changed;}Invalidate();}}
    public ScrollableControl ScrollPanel{get{return scrollPanel;}set{if(scrollPanel!=null){scrollPanel.Scroll-=panelScroll;scrollPanel.Layout-=panelLayout;scrollPanel.SizeChanged-=changed;}scrollPanel=value;if(scrollPanel!=null){scrollPanel.Scroll+=panelScroll;scrollPanel.Layout+=panelLayout;scrollPanel.SizeChanged+=changed;}Invalidate();}}
    public int Position{get{return editor!=null?editor.FirstVisibleLine:scrollPanel==null?0:-scrollPanel.AutoScrollPosition.Y;}}
    public int PageSize{get{return editor!=null?editor.VisibleLineCount:scrollPanel==null?1:Math.Max(1,scrollPanel.ClientSize.Height);}}
    public int MaximumPosition{get{return editor!=null?editor.MaximumFirstLine:scrollPanel==null?0:Math.Max(0,scrollPanel.DisplayRectangle.Height-scrollPanel.ClientSize.Height);}}
    private int Step{get{return editor!=null?1:Math.Max(1,Font.Height);}}
    public void ScrollTo(int position){if(editor!=null)editor.ScrollToLine(position);else if(scrollPanel!=null)scrollPanel.AutoScrollPosition=new Point(0,Math.Max(0,Math.Min(MaximumPosition,position)));Invalidate();}
    private Rectangle ThumbBounds(){int maximum=MaximumPosition;if(maximum==0)return Rectangle.Empty;int h=Math.Min(Height,Math.Max(24,(int)((long)Height*PageSize/(maximum+PageSize))));int y=(int)((long)Math.Min(Position,maximum)*(Height-h)/maximum);return new Rectangle(3,y,Math.Max(1,Width-6),h);}
    protected override void OnPaint(PaintEventArgs e){e.Graphics.Clear(BackColor);e.Graphics.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;Rectangle thumb=ThumbBounds();if(!thumb.IsEmpty){using(GraphicsPath track=DrawingTools.Round(new RectangleF(3,0,Math.Max(1,Width-6),Height),3))using(Brush b=new SolidBrush(TrackColor))e.Graphics.FillPath(b,track);using(GraphicsPath p=DrawingTools.Round(thumb,3))using(Brush b=new SolidBrush(Enabled?ThumbColor:SystemColors.GrayText))e.Graphics.FillPath(b,p);}if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(e.Graphics,ClientRectangle);}
    protected override void OnMouseDown(MouseEventArgs e){base.OnMouseDown(e);if(e.Button!=MouseButtons.Left||MaximumPosition==0)return;Focus();Rectangle thumb=ThumbBounds();if(thumb.Contains(e.Location)){dragging=true;anchorY=e.Y;anchorLine=Position;Capture=true;}else ScrollTo(Position+(e.Y<thumb.Y?-PageSize:PageSize));}
    protected override void OnMouseMove(MouseEventArgs e){base.OnMouseMove(e);if(dragging){int travel=Height-ThumbBounds().Height;if(travel>0)ScrollTo(anchorLine+(int)((long)(e.Y-anchorY)*MaximumPosition/travel));}}
    protected override void OnMouseUp(MouseEventArgs e){base.OnMouseUp(e);dragging=false;Capture=false;}
    protected override void OnMouseCaptureChanged(EventArgs e){base.OnMouseCaptureChanged(e);if(!Capture)dragging=false;}
    protected override bool IsInputKey(Keys key){Keys code=key&Keys.KeyCode;return code==Keys.Up||code==Keys.Down||code==Keys.PageUp||code==Keys.PageDown||code==Keys.Home||code==Keys.End||base.IsInputKey(key);}
    protected override void OnKeyDown(KeyEventArgs e){base.OnKeyDown(e);int line=Position;switch(e.KeyCode){case Keys.Up:line-=Step;break;case Keys.Down:line+=Step;break;case Keys.PageUp:line-=PageSize;break;case Keys.PageDown:line+=PageSize;break;case Keys.Home:line=0;break;case Keys.End:line=MaximumPosition;break;default:return;}ScrollTo(line);e.Handled=true;}
    protected override void OnMouseWheel(MouseEventArgs e){base.OnMouseWheel(e);int lines=SystemInformation.MouseWheelScrollLines;ScrollTo(Position-e.Delta/120*(lines<0?PageSize:lines*Step));}
    protected override AccessibleObject CreateAccessibilityInstance(){return new ScrollAccessible(this);}
    private class ScrollAccessible:ControlAccessibleObject{private LogScrollBar owner;public ScrollAccessible(LogScrollBar c):base(c){owner=c;}public override string Value{get{return owner.Position+" / "+owner.MaximumPosition;}set{int line;if(int.TryParse(value,out line))owner.ScrollTo(line);}}}
    protected override void Dispose(bool disposing){if(disposing){Editor=null;ScrollPanel=null;}base.Dispose(disposing);}
  }
  // The existing AutoScroll panel still owns layout, wheel and focus scrolling.
  // Clip only its native non-client scrollbar, exposing the same position through the themed track.
  public class ScrollViewport:Panel {
    private BufferedPanel clip;private bool arranging;
    public BufferedPanel Content{get;private set;}public LogScrollBar ScrollBar{get;private set;}
    public ScrollViewport(){DoubleBuffered=true;ResizeRedraw=true;clip=new BufferedPanel{Dock=DockStyle.Fill};Content=new BufferedPanel{AutoScroll=true};clip.Controls.Add(Content);ScrollBar=new LogScrollBar{Dock=DockStyle.Right,Width=12,ScrollPanel=Content,AccessibleName="页面滚动位置"};Controls.Add(clip);Controls.Add(ScrollBar);Content.Layout+=delegate{ArrangeContent();};Content.ClientSizeChanged+=delegate{ArrangeContent();};}
    private void ArrangeContent(){if(arranging||IsDisposed)return;arranging=true;try{for(int pass=0;pass<3;pass++){int native=Content.VerticalScroll.Visible?Math.Max(0,Content.Width-Content.ClientSize.Width):0;int width=Math.Max(1,clip.ClientSize.Width+native),height=Math.Max(1,clip.ClientSize.Height);if(Content.Width==width&&Content.Height==height)break;Content.SetBounds(0,0,width,height);}}finally{arranging=false;}}
    protected override void OnLayout(LayoutEventArgs e){base.OnLayout(e);if(Content!=null)ArrangeContent();}
  }
}
