<?php

namespace tpext\poster\admin\model;

use think\Model;

class PosterTemplate extends Model
{
    protected $autoWriteTimestamp = 'datetime';

    protected $name = 'poster_template';

    protected $pk = 'id';
}
