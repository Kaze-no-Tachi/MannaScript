#import "common.typ": *
#let data = json("data.json")
#show: setup

#letterhead(data.church)
#v(18pt)
#align(right)[#data.date]
#v(14pt)

To the #if data.toChurch != none [#data.toChurch] else [church receiving this letter]

#v(8pt)
#heading(level: 1)[Letter of transfer]
#v(6pt)

Dear Brethren:

This is to certify that *#data.name* is a member of #data.church.name in good standing and full fellowship#if data.receivedDate != none [, having been received #data.receivedHow on #data.receivedDateText].

#if data.meetingDateText != none [By vote of the church in business meeting on #data.meetingDateText, we] else [We] grant #data.name a letter of dismission and commend #data.name to your Christian love and fellowship. When #data.name has been received into your fellowship, membership with us will cease. Please notify us when #data.name is received.

#v(6pt)
By order of the church, #data.dismissedDateText.

#v(10pt)
#grid(columns: (1fr, 1fr), column-gutter: 24pt,
  signature("Church Clerk" + if data.church.clerkName != "" [, #data.church.clerkName] else []),
  signature("Pastor" + if data.church.pastorName != "" [, #data.church.pastorName] else [])
)

#v(1fr)
#line(length: 100%, stroke: 0.6pt + line-color)
#text(size: 9pt, fill: muted)[*Notice of reception.* Please return to #data.church.name: #data.name was received into the fellowship of ________________________________ on ______________.]
