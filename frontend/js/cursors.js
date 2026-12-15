/* ==========================================================================
  Tag Mania - color-matched cursors

  The cursor set in /images/cursor/*.cur is a one-color outline pack. A .cur
  file can't change color, so the same artwork is embedded below as alpha
  masks (32x32 PNG, white glyph + the original anti-aliasing + the original
  hotspot). Whenever the theme color changes, each mask is tinted with the
  player's color (plus a thin dark edge so it stays visible on any background)
  and published as a CSS variable:

      --cursor-default   --cursor-pointer   --cursor-text      --cursor-pen
      --cursor-crosshair --cursor-move      --cursor-wait      --cursor-progress
      --cursor-not-allowed  --cursor-ew-resize  --cursor-ns-resize
      --cursor-nwse-resize  --cursor-nesw-resize

  style.css uses them (e.g. cursor: var(--cursor-pointer)). Each variable
  starts out as the plain browser keyword, so nothing breaks while this loads
  or if canvas/data-URL cursors are unavailable.

  Which .cur each one comes from:
      default=arrow  pointer=pointer  text=text-select  pen=handwriting
      crosshair=precision-select  move=move  wait=busy
      progress=working-in-background  not-allowed=unavailable
      ew-resize=horizontal-resize  ns-resize=vertical-resize
      nwse-resize=diagonal-resize-1  nesw-resize=diagonal-resize-2

  The color follows theme.js (the "tagmania:theme" event), so it matches the
  site accent, which is the player's chosen color made readable.
  ========================================================================== */
(function () {
    'use strict';

    var SIZE = 32;
    var FALLBACK = {
        'default': 'default', 'pointer': 'pointer', 'text': 'text', 'pen': 'text',
        'crosshair': 'crosshair', 'move': 'move', 'wait': 'wait', 'progress': 'progress',
        'not-allowed': 'not-allowed', 'ew-resize': 'ew-resize', 'ns-resize': 'ns-resize',
        'nwse-resize': 'nwse-resize', 'nesw-resize': 'nesw-resize'
    };

    var MASKS = {
        "default": { x: 4, y: 4, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABYklEQVR42u2Xv0oEMRDGf7lrBf+BFuKDaGPtA6gIvoe1lbXPYKO9xYGVV4lPIRbiKXiC7eHYZDWEZDPZze5aODBwhEn2m29mvuSMiDCkjRjY/jSAR0CAnS4BmEAPpJpiA3gbsgSvFqQAp60RiIjrB/Jr7vq1pO3S26Nyn4G1CM4jwFg/j8ScOMzcluiBPWCqOOMDWE7EbNrSZfXAnTKJFYed+0jMzCb2kOoBvLrSwi9q+uUnLrTx0AncbQmi8lkMgIncBe6iKag71bnvwPqQUnxTNwVV1l8FGZDA+bVTIBnSXGdLgf3H2jFctPjwmf3wZyDzq5QQhZjYByYN6a4Udq5VwqbT8ARse2vPwFauFLs2t0qnAeD3jWrCUkGrzu9pBlPq8TaKR6mmDI2Fa1R4xrM1QwPAeK+hzt+EOVkugHEbxdSW4CWyPu6LgRALRW7MUYHG6+1ZbiL3g+mrBP9/Tjuxbwfoli5oSe/8AAAAAElFTkSuQmCC" },
        "pointer": { x: 13, y: 2, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABIUlEQVR42tVXwQ3CMAx0UIXEAsAAjMEIbMCHCZCQ+LEBS/BjA0ZgGB78+IAExwekEBw3iU1bLEVKrSa+ni+O6wBQm9ajli0XQEVE8MZUC8BlpoB72TXFgB98UAPqJwwg+GpYsPB3IuwsgPep2LSlgeJTYcXAnmEDKftbAZhH/HcPzJbnFeDGAsA58PlW9zxB3D5icRoIHSciGifUgSKNhCl4MAtGLxCltpSE2RPQ+fMhs3YWUf2N0YF4u4nHVKDyIADOqCDfAuQEIwopMnaRPbJE6BL8uYXM1dWBuqCODC23EJkGlwA4q4ZDw8Dam6+UcY6ltyGM6EdqJWw8FU13RK4EgJYFdLonrDKog1ILF21P2Ceiq2X+rX7NVAAqi0009gQhIibIeKK/hAAAAABJRU5ErkJggg==" },
        "text": { x: 16, y: 16, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABvUlEQVR42uWXv0oDQRDGf3tnEoSA2kdEEIKNhYVtIFWsJU9hZSFYiFaCYGHlW/gMtoKFhaAWBkTUWoWA5EyyNnMwHInZvdzlCheWHN/M7U3mzzezxlpLkWvOU9+oZ+shy8QAkzjYAIE8D0fInIwwniEwwKJ88CshWxCDPrP2QOzaGnAJrAJ94BU4E9k+sCznPQM7wLtTOKy1k3Yovy3rvlqJd8du1xAYoAQcABvAPNAEyiKPgCvgG7gDToEfp1A4eGDcPlb/+CjtOUGKsq1Isj0pvCNYxbe0fXmgr8qurPCyYAOl47SCKUjMpiGeLA3IZKUxwABh4t1AMJN3L0DKC6CrsK7Ef5CnATG/14AtoKFkDfn4DfCWRy+IXVsBboH1MXqPwCbQc03OwpPQpxsmQ9AEdkV2IVTsHYJpqLitqLg9KypGmlIIVBVWFaw0Cx6wkvFDhcU0bP8FE44aQs2sDAgVDUcKjxQdh3lSsabbusLrkge9vHjASM8/FBb8ayR7AE6UhzIbSrfzGEpdQjAUD9wD18CaTD0vwLno7AErEtKO6JpEqWZyMQFYmnAx+ci7FxR+NSvscjrp4FSD6S+ObBB/zYF6OAAAAABJRU5ErkJggg==" },
        "pen": { x: 3, y: 3, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABZklEQVR42tWXv0oEMRDGf3OK+ALnG1ja2QoWFgd3ByqiDyDY2Nr5UB4ooqCVlj6AhU+g11pcoWOzQoi7k2RNdnUgMDCbzJf5s/lGVJU+ZUDP8icBaLXOuwAgXg1YBSFdRODd+FaBldIANr0b+/ZFaQDPjj6vbi3ARWSafl0DvgMxbDvAfYku2DBu6wK6A7Ybzj2o9h61iUDI8QS4DHSHxnbPILLl3AOvgGmgJo6ja0ZVreWLZR8F7Lt1PiTiMdKE6GwBj4Z9DXhLfQskAGji6A81+w8d/TU1BbHpmAZS9eTYTlJT0DYde8As1BnSgpCkgBgBtxaANnwgVBNjR7+p2b/IQUgsENfAfg2/+JbVmD9hiXQAvADrOSlZyKEvp7FvQY5IaAzoXKTUioRWLVkLVjLPBf5hH8Cy9S/ITcv9SCz1MRckFWapwUQaZo0fkSk5GTUxoSHw2dVoJg6rPqv0ecku+H/D6Rcjrjjtq+njfQAAAABJRU5ErkJggg==" },
        "crosshair": { x: 16, y: 16, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABJ0lEQVR42u2XMY7CMBBFn5MgGg6A9gYUUFBR0NBzmj3InipIVEvHGTgAFSIZmrHWCrsJGm8SAbFkyZpRJt9//MdjJyL0OZLI753OXgA4QHSaQWQRAARIdV10yYCn/QM4AN+6NqXDAiDV3a+BObDQdchIJykAKGNVkPWsovgAA4CnB5D9ofPkARkmlY2kga9ONdIEQBoqm/edA9tZ7UUMA762T4FVDQspcNXi48cGGGm8omb3e+AU/Aun17EvoWMtrbOWUn4ElsDFs538grJs8czdnQEXNCSWFHyq7QvILSlARKxzKz9ja41jkWGmDEwC20SZ8b5WZejUX1YCF4FvKMUDgPdoydx/MGgB4OWWa1sOsLNIsFqKrSzQ0AO89tMsmoFYFUS/7W89JLHsqAxZnQAAAABJRU5ErkJggg==" },
        "move": { x: 16, y: 16, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAACqUlEQVR42r2XvWsWQRDGf3t3mg9s/CBRokLQxkqwM/4LFtZKBFPYKlgJKVKIRSo/CkVR1EILLQQ7bUREC+MrVgExIEYIglgFjSHvPTazui6Xy+3ljQvLLbuzM3O7zzyz4ySR2ByQASXwDNgBHAaWbK1M0iYppTtJhY2v6297JCmz7lJ0pjrgjV80w6WkFRvfsbU8xYkU47l9z5rBd5IWJC1J6tjctMlkvXbAGz9hhmYl7ZU0ZydwQNILWzsf7antWSIA+4AOcBT4DAwCOfAdOAa8B3YmIbpFFPg2CHwARoD9wBxQACspSooWIUhFuHVtrpv6F6lX4I+rXGUt64UDufU2re4+K/UWFQ512ZjWDWyU8Qk4864ETgNTtuZ6YNhT95TpLs2W81TsAuKYtFiel9Qf0asLZJ2kAUlfTH7U5vIK2cx0zZvsZEBWLiSFKyYwI2mkITl5pU3kR0y3JF3yuaUANgG3gHEjknFgERhaBe3OwNYXgGoI+BXfb4StRdP9ADgDbAUmnKSXwBEDyU/7bm6YVgfNoR9rRIB3YtmcHrDv88L+xIdQN/hDNSSlJiEYrneD8RYnqQ+4DRwHXgEngW81p+Ad7AfeALuAQ5Yb6q5g2R4v94Ax4D4wEYLkqgHktaThRBDubiA/bLpltv6k46ownDUDeQ/C0OuZrQrDIriPHLgAfDWQlDV3G2NEUQ/nPVauGchvBqSnOB1nDdAfYuCjpeNR4FPD/f/IxLmgDGK71zmhUm9RkzTa8v5ayWhd7wFXsy+9Jmj5IJEZyqLjVZt3RJZ4f6eAt8A+o18/vwhsB2aAy9Genp7AsrHeE2BPkDu2AY+Bg8DCRpVmnqzOGaF0/mdhEpdm0xWl2d2NLs3i4vRGUJw+bFucunWU5wKe2sNizPCRHIq/AeU021sKvvalAAAAAElFTkSuQmCC" },
        "wait": { x: 16, y: 16, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAADIElEQVR42s2XS29NURTHf/fR69GJRz1mGpFWUOLRikFJDJp0goTPYEDiMTf1BQx9AUE9B15FPAZIKBKvEgNh4DEUxW3v/Rv4n2Y5zrluqxUr2Tk5e6/1X2uvtfbaaxckkaKix3RQ3WOcChkG/FMqR2MAAYuBzdPghTpwE/gQdI17oGCmFuA+0DVNG34CrAdG/a9ijqUAVaA2BUprQWE9vRhzIPHCAuAosM1uOgS8AUr+rwIjyQ6CHMBsoOK5GrAEOOy188Bu4FOQ/SUH5P+PwClgu4GeAecC30yg1wZFGgOuAt/C3I5g4ICxy+a1VimOoqSCpA5J3/WTrnhuhqTZkl4on55JmmXegqRBz383ZsE6xnWmDSAwXJNUlzQmaZPnZkl63MCAh1aOZcaMcTWFPT6y6kDJ8esDLjs0T4GNjv1iYItPjEL+jPqYvXcu3ANWeq0PGAzY5IUgGSV/j4fdXZTUmsMfR6t5EzqWwuRPISDEak4q5g8krTVPRVKLR8Vz6yQNpXJiTsitpg2I8WqX9DSAfpG0L4N/v9cSeiJpSV7smzEgCs6VdCKVcGclLZS0SNK51NoJyzRU3owBaYC9kr4GRW8lvQv/I5L25MhO2oAkJ5Ik6pB0R9JoUDwq6a7XkoQrNIM9kRtP4cLKkiumKmuTqBMLwcFQISXpjYdCxTswlSFIANqcdJHOeL5N0umMBG372yRMBJemasGIj1zWMRwJfC8sO6ljWPSYJ+ll6mx3NyhEPeZJ6KWk+QGvaQOSjB8IYIN55TRDdjDInWxUihtdRv3ABWf/MLAGWAUsc1NSzOikKsAr9xCPgA7z9QOXmr2MElfd8FVad41freapyzKJ/PW8XMhrSDolVQ2W3OW9EzCgN/QUyfHszGpIyhnFZAzoccEBOOLvbbu/M6MXjP3hMPA6yG51aLq9VorNafpdUHPDsStUvk7/l4HPjn8jWg5sMFZ7wNnpnrHhu6ACDAEr3OEUM5rPybTldXv0ObA2bELlDDdWQ82fCiqFTVSDRzLfBfK7YPMU7DzLE7f8LvgtBP/F4zR6ojRN+mrpEPwAeZ+uNvNnUKYAAAAASUVORK5CYII=" },
        "progress": { x: 6, y: 6, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABMUlEQVR42u2XsU4DMQyGP0MlJgZUuqGKmQfozsTAwFqJJ+jEhhjLG8BGX6QjeyV29i4d2pGpQjJLTr1auebIpZflLFlRnNj3K8lv+0RVySknZJYOQAcgBOAyJ4AhsAbUaesAlm4UYFUCosA4FQAJJCIFtsCZse3FaAKgFwJY8cHCdp6DBQp8OyA/bQFQoO9GAW7Mmk8f60VWDemz7uSrZF+U7NZHD6ztaR0AeILN3fzN7LsK+DUCcGHmT2bP64HTuK2K3atLVw8N32v6fgCfVXSNrQX/4f6krWJUnMzUqZX7WBb47tRnH5jX3zc+E5+fRPSEGpF+NfUb+M3ZkDwApxFvI6oahoKGrmLjUrikZoGUgLwE6occ4wQKGQGLJvlCEv4Z3QHXwCxlR9S15R2Ao8sfJIzW8mIdkKkAAAAASUVORK5CYII=" },
        "not-allowed": { x: 16, y: 16, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAADgElEQVR42tWXz29VRRTHP/feRkBeeEVqwRg3RmVtoim4AupCl7IwJu40hAUL3Zug/h+GnYUEJWEDgYS4gVZjYF1LS4KaqKQRSNT+fO/r5jvmZDr3vdulk0xm7sycc75zzp3zo5LELloF1B5LTcDQYzeGHQEkwYOOfJuuQLoAaILgvcCbwBvAy8BzXn8MrAB3gR+AjQJti86ktl5Jqj1/QdJ5SUsa35YkfW4azKNqkzNKeJqfk/QoCNgeITzuPTJtied/vWSCyrbbB1wAPvD6wCoF+AW4Dzzx9yTwKvCSv7eBCc8vAh8B64F3qwmS2p+V9J1vsilp4NtdlHRKUq9wm/2SZiXNBS2se7xlnjvMkTNpPF424YaFDyW9l52tfb4J/0rqJyQtm8eax8uZjB0AmmDzdPOhpC2PtyQd8g2alv+mkTTh7yOS7mWaOJeDIPtTj0h64lsPgiq3PC5ImizdJOsRxMNgwseSpi2rigASwZeZwPd986jKBUn9AHwciJPW4Kbpv4j7BDR7JD3wYUn6xgcnJc1nIOaDJrqA+NZ0Q0krllVJqqIqj2dv+WTY6xdAdDFHY0GzpklmPZb2I8pPg81/87OK+20g+iNApCfXk/R74P9J4l0Hl/BamP8E/O0AtG0H9BR4F1hwTFgHjgHXgb4dVV2IjhXwF7AY1l9Jk0jQD/M/g1eMXrAE4ngAMSyASN+rYW06AawztCVgBBB1RxBNS0jfISsKehrmBz0OMybDDMT3BrFmENeAA1ncSDymAp8/Eqg6s3tqR4FesGEOIpnjHWDegWsNeMuaSCAmzKNnnqmtxGCU/t6Z7BnOjnC7ke6ApNum+cfjHa+nc29nz3AmPsPoiJaDI7qSPcNSrwOIOxmI2wHE1eCI7ueOKAo5nwWiU7sA0S+AuGl3Ht37Z7krjlp4XtKqzTCQ9HNIrUaBKJljKzieFNxWJU2VglFkcibzdnclHQ4gmpb0Kq0flHQjC+UpEJ1pC8c5iLkMxHIwR5eE5HTQ4oZ5zI1LSGJKtse3iMmEJF1ytlNKyXreuxRUnm5+wzx3pGSjktK9wFfAh4VE81dgyfVAclxHgRcLCezXwMeuFcYmpaUU+qyjo7K3XGqDLKKeHZeWdy1MDjuTWexQmCz6OU93KUx2W5o9A7wOzFjlUyHSLQI/AveAza6l2f+iOB1VnisLtbsuz/8F5s9sOU+XqmYAAAAASUVORK5CYII=" },
        "ew-resize": { x: 16, y: 16, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABeUlEQVR42u2XPU7DQBCFvzUOSYocgSZFjsAFKCJRpedidKloERRIkHABOAIlh0AJITwKnqXF+A+DcIqsNBrZnnnv2eudnQ2S6HIkdDz2AnZeQPilyMQYrQQEQMB7SxGJc1UlIqm4L2AITAwUfkAenDMBBsYq5pKUt8R+KGkpaS1pmntWZVnM1Ln3xirML0seSFroc2ztxw1EZM/GudxSEXXkL/bXkkaOCRUCgmNGzokxlkUiisjvCsjTiKBuCrKYtImImLwfka/tbyyqZ0sbWhY/MEaM+UUEEfmtA1aeu3mDt21qc2Ou8v9ECvSBS2AKbHz96qVzDhx4SbUtRFtjvRl7A5wAV8AsSHoAjh2Q/lMF3vrFHjvfC4KkbApO/Xl6noIL+7+YgkPgzD7jWACzzn/CnVmGnRainSjFO7EZdbIdh5JzQdbNDIEj4CnqkJo2JHJD8gysIsxvdaAOhLLkhi0ZVeJDzckoRO1V20Kkqi8X9kezvYCuBXwAMqgd4LnZvQQAAAAASUVORK5CYII=" },
        "ns-resize": { x: 16, y: 16, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAACD0lEQVR42u2XsU4cMRRFjx1YdrtU6VLQ0OUfEokiNBSET6NDKF8QJJItFmZR8hFUFDR0+YAs7MK8NNfK0zAza89KqbBkefR8fe/dmfXzczAzClsEamAM/FLsI/Dg5vKbmZX0qHHHzKb2r00V85isPlR8JuGVuilWbKJUfOzEl+4NLJ2JcYmJUvFLCT3ay5ZilyUmSsSvJPCg8cmJPzXmrnJN9ImHFvE/Gr+a2ZkzcKaYx3gTodRAkPO3ZlY1iKfCnDgDJ4pNG9hKHLHLROzYnUH7+R2wDxgwAb4DR8LsOHx6PhJmojX74qjF2ZpU2lqtuVvgAFgAP4Bj4NkZ9PiguWNhF1p725egtnpyVCKdAR+Ae2AFjCT0IqcBb4Al8AV4D9y1mM02kEijiFhH5kyvtGZtat7KyNbpc5g6GaZDhtlsAxQfMPlmO/+E/629Gng1EAtwoYA35HLHTEzt9neOuLn8sZGBlEx2gW2XGfv4TNjdvkMox0Ai+wzcAN9E/NxBmg6jbWFvtLbf9JpKaE/neq3xwsxGmjt19cCpYiNh/Jq9vsoorjmEfgPX+nUL4BA4F+bR4dPzuTALrbkWR+xMzZklWTWgJKs2Kcman2JiZvOConSuNRsVpW0mqoyyvMoVH3Ix8SbaLiZF4kOvZv5z+KvZvFS81EDTxMy9gdkQcTMjbHA9nwA/FfukrVd8Pf8LhDIIkjN+3DUAAAAASUVORK5CYII=" },
        "nwse-resize": { x: 16, y: 16, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAACB0lEQVR42rWXMY7VMBCGPzvZghppL0DxGipOQUMNaOEIsA1XANHCGV6zEhUScAuKXUo4ACvRI15efoo3frL84iR2siNZk0Sx5/d45p8xkm50kF5l0tmc95KQ1JguGh54yEEc5eKARyyQFtCE8b39k/veLQUwtfNmZC5rABiS4JVb4B3g7b1P/gH4ZrpfC4AiY/eBB8DrGWupBoCTNDSxt10HfQW8sGclxvra3R9gn8qt6b3pf6a3ljpekqtJuaFBkteS9ErSh8T4EAi/BgA/cIYOuDS3nwE70x1wAWwjlzsWSjuSms8jo51939k7UUxUB2AOQG8LnpkRzOgu8shqINoJmvUFIFxNNowBCJ7IgegyIDRjU0f6b43TA7enC4TnFERtTCiyd/RAk3B+m2FGvyAmAqltgLfAPVvzGqvnXyV9kfRJ0ibK9ThnXfRtW8gTrek3KeuVEscYiN0IYwYAl0Z4f0138RHERUgTBac0JuIgbGydJg3C2eWjIiZ8TRoykaIlILQ2gLHjGOKJlxHg1QCUxEQLPBtq35YCmBsTT4HfwM+TKrpWYzGRovuk2TmKG+7IZksa4S5K5a3tPG3vTlqyuxwfjXD2udtXbQyEorUBHg90RqHi/QL+AOe5C1DtETRGYJ+BJ3dxMSmZ3xmYJuOpZiyD1gDQzjCUPUq/EMD3yl4wzPnxH3kJdYQEdGyIAAAAAElFTkSuQmCC" },
        "nesw-resize": { x: 16, y: 16, png: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAACCklEQVR42q2XPW7VQBSFvxk7BTVSlkCFKNKxBBpahMIWUEok6KO0yRpeJFInRZaQiiKhgSW8DYB4tk+aO9EwGfvZMx7pavzs8Ttn7s+ZayRRYI3NZ5IGSZ2WjcHmB0/dOAJcwXvhnddtJYHOrAc0AtRMvK81CLRmJcM5SRS6UMAr4F3iVgBvzwfgK3Bov5+Fq5R5YP3bbGxcAC+NiM+RqA2BN4s94wxwA3yIwIdkrW2lrAxz5iR5u95Ymf2zubd5m9bjWuB+AjzM55I+2/WTbtTqQJx8we3HVh0HwM7mK+AkWqs4hrXgLgHfWW4FEpfAR1vX5pJobfCDiMQl8MmuQ1muUoY+4/Zd4vYA7qfkuo2kUtGOVBnzGDy785hAv5LbuxFwJQLWm7lA4Ax4Yw//AN+AX5F4zI15Ck7Gk8HjTXzjS7LoLkNgaczTnYf/uQHeAi9sM/eYKHSS/tp8YoLSTijcLhGZTSRIbomIpUnYJBlbG/NcDv13KLV7Sm2ojHnuFO3n6oAqYr5YUNJ7zlw8t85VKqftSJsl4Lud5zUxX+SB+KQ6T8BTbZ8b8xm91fOxTZqI6lKbMqd8V5q2UVd7RGZY0wND5IFO0sWKndNsDwSh2AKnUWUMmXW3Jt2uJCfGCCwZ18B7U9G+pAy15/tu7LOrN9Cq1r6d8XHZTOh6NQEP/KyoaQE/agg8Apj2L3G/bUk6AAAAAElFTkSuQmCC" }
    };

    var images = {};
    var loaded = 0;
    var total = Object.keys(MASKS).length;
    var color = '#4faafe';
    var queued = false;

    function tint(img, fill) {
        var c = document.createElement('canvas');
        c.width = c.height = SIZE;
        var ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        ctx.globalCompositeOperation = 'source-in';
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, SIZE, SIZE);
        return c;
    }

    function render(img, fill) {
        var c = document.createElement('canvas');
        c.width = c.height = SIZE;
        var ctx = c.getContext('2d');
        var edge = tint(img, 'rgba(0, 0, 0, 0.55)');
        [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (d) { ctx.drawImage(edge, d[0], d[1]); });
        ctx.drawImage(tint(img, fill), 0, 0);
        return c.toDataURL('image/png');
    }

    function paint() {
        queued = false;
        if (loaded < total) return;
        var style = document.documentElement.style;
        Object.keys(MASKS).forEach(function (name) {
            try {
                var url = render(images[name], color);
                style.setProperty('--cursor-' + name,
                    'url("' + url + '") ' + MASKS[name].x + ' ' + MASKS[name].y + ', ' + FALLBACK[name]);
            } catch (e) { /* keep the keyword fallback */ }
        });
    }

    function schedule() {
        if (queued) return;
        queued = true;
        (window.requestAnimationFrame || window.setTimeout)(paint);
    }

    function setColor(hex) {
        if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return;
        color = hex;
        schedule();
    }

    Object.keys(MASKS).forEach(function (name) {
        var img = new Image();
        img.onload = function () { loaded++; schedule(); };
        img.src = 'data:image/png;base64,' + MASKS[name].png;
        images[name] = img;
    });

    window.TagManiaCursors = { setColor: setColor };

    // Follow the site theme (theme.js applies a saved color before this file runs).
    var theme = window.TagManiaTheme;
    if (theme && theme.current) color = theme.current().accent || color;
    window.addEventListener('tagmania:theme', function (e) {
        if (e.detail && e.detail.accent) setColor(e.detail.accent);
    });
})();
